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
const html=fs.readFileSync(path.join(root,'site/index.html'),'utf8');
assert.ok(html.includes('/config.js')&&html.includes('/app.js'),'carga frontend');
assert.ok(html.indexOf('/config.js')<html.indexOf('/app.js'),'config antes del cliente');
assert.ok(!html.includes('Red privada'),'interfaz adaptada a nube');
const schema=fs.readFileSync(path.join(root,'supabase/01_esquema.sql'),'utf8');
const functions=fs.readFileSync(path.join(root,'supabase/02_funciones.sql'),'utf8');
const api=fs.readFileSync(path.join(root,'supabase/03_api.sql'),'utf8');
assert.ok(schema.includes('enable row level security'),'RLS requerido');
assert.ok(schema.includes('after insert on auth.users'),'perfil automatico');
assert.ok(api.includes('grant execute on function public.api_restaurante(text,jsonb) to authenticated'),'RPC autenticada');
assert.ok(api.includes('grant execute on function public.obtener_rol() to authenticated'),'RLS lectura');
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
