const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const js=fs.readFileSync(path.join(root,'site/app.js'),'utf8');
const found=js.match(/function remoteAction\(path,method,body\)\{[\s\S]*?\n\}/);
assert.ok(found,'Adaptador de operaciones ausente');
const context={URL};vm.createContext(context);vm.runInContext(found[0]+'\nthis.call=remoteAction;',context);
const cases=[
 ['GET','/session','sesion'],['GET','/bootstrap','datos_iniciales'],['GET','/orders/9','consultar_pedido'],
 ['GET','/orders','listar_pedidos_por_fecha'],
 ['POST','/orders','crear_pedido'],['POST','/orders/7/edit','editar_pedido'],['POST','/orders/7/status','actualizar_estado_pedido'],
 ['POST','/orders/7/payments','registrar_pago'],['POST','/orders/7/refunds','registrar_reembolso'],
 ['POST','/daily-menu','guardar_menu_diario'],['POST','/products','guardar_producto'],['POST','/ingredients','guardar_ingrediente'],
 ['POST','/stock-movements','registrar_movimiento_inventario'],['GET','/stock-movements','listar_movimientos_inventario'],
 ['POST','/suppliers','guardar_proveedor'],['GET','/purchases','listar_compras'],
 ['POST','/purchases','crear_compra'],['POST','/purchases/4/status','actualizar_estado_compra'],
 ['GET','/recipes/23','consultar_receta'],['POST','/recipes/23','guardar_receta'],
 ['POST','/settings','guardar_configuracion'],['GET','/users','listar_personal'],
 ['POST','/staff','actualizar_personal'],['GET','/reports?from=2026-11-01&to=2026-11-30','consultar_reporte'],
 ['GET','/backup','crear_respaldo']
];
for(const [method,url,expect] of cases){const [action]=context.call(url,method,{});assert.equal(action,expect,`${method} ${url}`)}
assert.equal(context.call('/orders?day=2026-11-01','GET',{})[1].day,'2026-11-01');
assert.equal(context.call('/orders','GET',{})[1].day,null);
const html=fs.readFileSync(path.join(root,'site/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'site/style.css'),'utf8');
assert.ok(html.includes('/config.js')&&html.includes('/app.js'),'carga frontend');
assert.ok(html.indexOf('/config.js')<html.indexOf('/app.js'),'config antes del cliente');
assert.ok(!html.includes('Red privada'),'interfaz adaptada a nube');
assert.ok(html.includes('id="inventorySearch"')&&html.includes('data-inventory-filter="low"'),'filtros interactivos de inventario');
assert.ok(html.includes('id="dailyPreview"'),'vista previa del menú diario');
assert.ok(html.includes('mesa-clara-lockup.svg'),'logo integrado en la interfaz');
assert.ok(html.includes('mesa-clara-lockup-dark.svg'),'logo de alto contraste para la barra lateral');
assert.ok(html.includes('/favicon.svg?v=5')&&html.includes('/icon.svg?v=5'),'favicon e icono versionados');
assert.ok(js.includes("addEventListener('input',()=>{ $('#dailyForm').dataset.menuDirty='1';renderDailyPreview(); })")&&js.includes("addEventListener('change',()=>{ $('#dailyForm').dataset.menuDirty='1';renderDailyPreview(); })"),'vista previa viva del menú');
assert.ok(js.includes('finance-chart')&&js.includes('expenses_cents')&&js.includes('elapsedSinceOrder'),'gráfica comparativa y tiempos de cocina');
assert.ok(js.includes('productPreviewId')&&js.includes("act==='preview-product'"),'selección del producto en la vista previa');
assert.ok(html.includes('kStation1')&&html.includes('kStation2'),'carriles separados por estación');
const elapsed=js.match(/function elapsedSinceOrder\(createdAt\)\{[\s\S]*?\n\}/);
const elapsedContext={};vm.createContext(elapsedContext);
vm.runInContext(elapsed[0]+'\nthis.elapsedSinceOrder=elapsedSinceOrder;',elapsedContext);
assert.equal(elapsedContext.elapsedSinceOrder('not-a-time'),'hora por confirmar','manejo de hora no válida en cocina');
for(const logo of ['mesa-clara-isotipo.svg','mesa-clara-lockup.svg','mesa-clara-lockup-dark.svg']){
 const svg=fs.readFileSync(path.join(root,'site',logo),'utf8');
 assert.ok(svg.startsWith('<svg')&&svg.includes('<title'),'logo SVG accesible: '+logo);
}
const lockup=fs.readFileSync(path.join(root,'site/mesa-clara-lockup.svg'),'utf8');
assert.ok(!lockup.includes('LOS GIRASOLES'),'lockup sin nombre del restaurante');
assert.ok(fs.readFileSync(path.join(root,'site/mesa-clara-lockup-dark.svg'),'utf8').includes('fill="#fffaf0"'),'texto claro del lockup para sidebar oscuro');
assert.ok(css.includes('.kitchen-grid .kitchen-lane:nth-child(2) .lane-head')&&css.includes('color:#f5f0e2'),'encabezados de estaciones legibles');
const inventoryFilter=js.match(/function filterInventory\(items,search,filter\)\{[\s\S]*?\n\}/);
assert.ok(inventoryFilter,'filtro de inventario ausente');
const inventoryContext={};vm.createContext(inventoryContext);
vm.runInContext(inventoryFilter[0]+'\nthis.filterInventory=filterInventory;',inventoryContext);
const inventoryItems=[
 {id:1,name:'Jitomate',unit:'kg',active:true,stock_milli:500,min_milli:1000},
 {id:2,name:'Arroz',unit:'kg',active:true,stock_milli:4000,min_milli:1000},
 {id:3,name:'Cebolla',unit:'kg',active:false,stock_milli:0,min_milli:500}
];
assert.deepEqual(Array.from(inventoryContext.filterInventory(inventoryItems,'jito','all'),x=>x.id),[1],'busca de inventario');
assert.deepEqual(Array.from(inventoryContext.filterInventory(inventoryItems,'','low'),x=>x.id),[1],'filtro bajo mínimo');
assert.deepEqual(Array.from(inventoryContext.filterInventory(inventoryItems,'','ok'),x=>x.id),[2],'filtro en orden y exclusión de inactivos');
assert.ok(js.includes('data-action="quick-movement"')&&js.includes("type==='entrada'"),'acción rápida de reposición');
const schema=fs.readFileSync(path.join(root,'supabase/01_esquema.sql'),'utf8');
const functions=fs.readFileSync(path.join(root,'supabase/02_funciones.sql'),'utf8');
const api=fs.readFileSync(path.join(root,'supabase/03_api.sql'),'utf8');
assert.ok(schema.includes('enable row level security'),'RLS requerido');
assert.ok(schema.includes('after insert on auth.users'),'perfil automatico');
assert.ok(api.includes('grant execute on function public.api_restaurante(text,jsonb) to authenticated'),'RPC autenticada');
assert.ok(api.includes('grant execute on function public.obtener_rol() to authenticated'),'RLS lectura');
assert.ok(api.includes("'expenses_cents',coalesce(p.expenses_cents,0)")&&api.includes("purchase_order.status='recibido'"),'costos de compras recibidas en reporte');
assert.ok(api.includes("purchase.status='enviado' and next_status in ('recibido','cancelado')"),'compra de una recepcion');
assert.ok(functions.includes("if (select value from public.configuracion where key='inventory_auto')<>'1'"),'inventario seguro por defecto');
const migration=fs.readFileSync(path.join(root,'supabase/00_migrar_tablas_a_espanol.sql'),'utf8');
for(const table of ['personal','configuracion','productos','menu_diario','pedidos','detalle_pedidos','movimientos_pago','historial_pedidos','ingredientes','movimientos_inventario','proveedores','compras','detalle_compras','recetas']){
 assert.ok(schema.includes('public.'+table),'Falta tabla '+table);
 assert.ok(migration.includes("'"+table+"'"),'Falta migración '+table);
}
for(const table of ['pedidos','menu_diario','productos','ingredientes','compras','movimientos_pago']){
 assert.ok(js.includes("table:'"+table+"'"),'Realtime apunta mal '+table);
}
console.log(`✓ ${cases.length} rutas cloud, 14 tablas y migración, permisos y guardas revisados.`);
