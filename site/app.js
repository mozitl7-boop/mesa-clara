/* Mesa Clara · interfaz sin dependencias, apta para Safari iPhone y PC. */
'use strict';
const $=s=>document.querySelector(s);
const $$=s=>Array.from(document.querySelectorAll(s));
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const money=c=>(Number(c||0)/100).toLocaleString('es-MX',{style:'currency',currency:'MXN'});
const pesos=v=>Math.round(Number(v||0)*100);
const qfmt=n=>(Number(n||0)/1000).toLocaleString('es-MX',{maximumFractionDigits:3});
const time=d=>d?new Date(d).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}):'—';
const dayfmt=d=>d?new Date(d+'T12:00:00').toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'short'}):'—';
const pretty={pendiente:'Pendiente',preparando:'Preparando',listo:'Listo',entregado:'Entregado',cancelado:'Cancelado',salon:'Salón',telefono:'Teléfono',whatsapp:'WhatsApp',mesa:'Mesa',recoger:'Para recoger',domicilio:'Domicilio'};
let state={user:null,csrf:'',settings:{},today:'',products:[],daily:null,orders:[],inventory:[],suppliers:[]};
let page='panel',draft=[],editOrderId=null,purchaseDraft=[],recipeDraft=[],recipeProductId=null,modalContext=null,loadInProgress=false,reportData=null,inventoryFilter='all',productPreviewId=null;
let toastTimer=null;
let orderRange=null,orderResults=null,orderRequest=null;
const restaurantZone='America/Mexico_City';
const orderOffset=new Intl.DateTimeFormat('en-US',{timeZone:restaurantZone,timeZoneName:'longOffset'});
const orderDateTime=new Intl.DateTimeFormat('es-MX',{timeZone:restaurantZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function notify(message,error=false){const t=$('#toast');t.textContent=message;t.classList.toggle('error',error);t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),3800)}
function loading(button,on){if(!button)return;button.disabled=!!on;button.dataset.loading=on?'1':''}
const cfg=window.MC_CONFIG || {};
const configured=cfg.url?.startsWith('https://') && cfg.url.includes('.supabase.co') &&
  cfg.publishableKey && !cfg.publishableKey.includes('PEGA_AQUI');
const supa=configured && window.supabase?.createClient
  ?window.supabase.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})
  :null;
let liveChannel=null,refreshTimer=null;
function remoteAction(path,method,body){
 const u=new URL('https://mesa.local'+path), p=u.pathname, m=method;
 const base={id:null,...body};let x;
 if(p==='/bootstrap')return ['datos_iniciales',{}];
 if(p==='/session')return ['sesion',{}];
 if(m==='POST'&&p==='/orders')return ['crear_pedido',body];
 if(m==='POST'&&p==='/products')return ['guardar_producto',body];
 if(m==='POST'&&p==='/daily-menu')return ['guardar_menu_diario',body];
 if(m==='POST'&&p==='/ingredients')return ['guardar_ingrediente',body];
 if(m==='POST'&&p==='/stock-movements')return ['registrar_movimiento_inventario',body];
 if(m==='POST'&&p==='/suppliers')return ['guardar_proveedor',body];
 if(m==='POST'&&p==='/purchases')return ['crear_compra',body];
 if(m==='POST'&&p==='/settings')return ['guardar_configuracion',body];
 if(p==='/users'&&m==='GET')return ['listar_personal',{}];
 if(p==='/stock-movements'&&m==='GET')return ['listar_movimientos_inventario',{}];
 if(p==='/purchases'&&m==='GET')return ['listar_compras',{}];
 if(p==='/reports')return ['consultar_reporte',{from:u.searchParams.get('from'),to:u.searchParams.get('to')}];
 if(m==='POST'&&p==='/staff')return ['actualizar_personal',body];
 if(p==='/backup')return ['crear_respaldo',{}];
 if((x=p.match(/^\/orders\/(\d+)(?:\/(status|edit|payments|refunds))?$/))){
   const a=!x[2]?'consultar_pedido':({status:'actualizar_estado_pedido',edit:'editar_pedido',payments:'registrar_pago',refunds:'registrar_reembolso'}[x[2]]);
   return [a,{...base,id:Number(x[1])}];
 }
 if((x=p.match(/^\/purchases\/(\d+)\/status$/)))return ['actualizar_estado_compra',{...base,id:Number(x[1])}];
 if((x=p.match(/^\/recipes\/(\d+)$/)))return [m==='GET'?'consultar_receta':'guardar_receta',{...base,id:Number(x[1])}];
 throw Error('Operación no disponible en la nube: '+p);
}
async function api(path,opts={}){
 const method=opts.method||'GET',body=opts.body||{};
 if(!supa)throw Error('Falta configurar Supabase: edita config.js con la URL y publishable key de tu proyecto.');
 if(path==='/login'){
   const {data,error}=await supa.auth.signInWithPassword({email:body.username,password:body.password});
   if(error)throw Error('Correo o contraseña incorrectos, o cuenta sin autorizar.');
   return {ok:true,csrf:''};
 }
 if(path==='/logout'){
   if(liveChannel){supa.removeChannel(liveChannel);liveChannel=null;}
   const {error}=await supa.auth.signOut();if(error)throw Error(error.message);
   return {ok:true};
 }
 if(path==='/change-password'){
   const {data:userResult,error:userError}=await supa.auth.getUser();
   if(userError||!userResult.user)throw Error('Sesión caducada');
   const {error:loginError}=await supa.auth.signInWithPassword({email:userResult.user.email,password:body.old_password});
   if(loginError)throw Error('Contraseña actual incorrecta');
   if((body.new_password||'').length<8)throw Error('Mínimo ocho caracteres');
   const {error}=await supa.auth.updateUser({password:body.new_password});
   if(error)throw Error(error.message);
   return {ok:true};
 }
 if(path==='/setup'||(path==='/users'&&method==='POST'))
   throw Error('Las cuentas se crean únicamente desde Supabase Authentication, por seguridad.');
 if(path==='/session'){
  const {data:{user},error}=await supa.auth.getUser();
  if(error||!user)return {authenticated:false,needs_setup:false};
 }
 const [action,params]=remoteAction(path,method,body);
 const {data,error}=await supa.rpc('api_restaurante',{p_action:action,p_data:params});
 if(error){
   if(/Acceso denegado|JWT|not authorized/i.test(error.message)){showAuth(false);throw Error('Cuenta sin rol autorizado. Pide al administrador que active tu usuario.');}
   throw Error(error.message||'No se pudo guardar la operación.');
 }
 return data;
}
function scheduleRefresh(){
 if(!state.user||document.hidden)return;
 clearTimeout(refreshTimer);
 refreshTimer=setTimeout(()=>load().catch(e=>notify('Error de sincronización: '+e.message,true)),700);
}
function startRealtime(){
 if(!supa||liveChannel)return;
 liveChannel=supa.channel('mesa-clara-operaciones')
  .on('postgres_changes',{event:'*',schema:'public',table:'pedidos'},scheduleRefresh)
  .on('postgres_changes',{event:'*',schema:'public',table:'menu_diario'},scheduleRefresh)
  .on('postgres_changes',{event:'*',schema:'public',table:'productos'},scheduleRefresh)
  .on('postgres_changes',{event:'*',schema:'public',table:'ingredientes'},scheduleRefresh)
  .on('postgres_changes',{event:'*',schema:'public',table:'compras'},scheduleRefresh)
  .on('postgres_changes',{event:'*',schema:'public',table:'movimientos_pago'},scheduleRefresh)
  .subscribe(status=>{
    if(status==='SUBSCRIBED')document.querySelector('.sidebar-bottom').textContent='● Sincronización en línea';
  });
}
async function exportData(format){
 const data=await api('/backup');
 let filename,content,type;
 if(format==='csv'){
  const lines=[['Código','Fecha','Canal','Entrega','Estado','Cliente','Total MXN','Cobrado neto MXN','Observaciones']];
  const net=new Map();for(const x of data.money){net.set(x.order_id,(net.get(x.order_id)||0)+(x.kind==='cobro'?1:-1)*x.amount_cents)}
  const safe=v=>{const s=String(v??'');return /^[=+\-@]/.test(s)?"'"+s:s};
  for(const x of data.orders){lines.push([x.code,x.created_at,x.channel,x.delivery,x.status,safe(x.customer),
    (x.total_cents/100).toFixed(2),((net.get(x.id)||0)/100).toFixed(2),safe(x.note)]);}
  content='\uFEFF'+lines.map(row=>row.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
  filename='mesa_clara_pedidos.csv';type='text/csv;charset=utf-8';
 }else{
   content=JSON.stringify(data,null,2);filename='mesa_clara_respaldo_'+new Date().toISOString().slice(0,10)+'.json';type='application/json';
 }
 const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}

function can(role){return state.user?.role==='admin'||state.user?.role===role}
function admin(){return state.user?.role==='admin'}
function operations(){return admin()||state.user?.role==='operacion'}
function canMenu(){return operations()||state.user?.role==='cocina'}
function kitchen(){return canMenu()}
function showAuth(setup){$('#authPage').hidden=false;$('#shell').hidden=true;$('#setupIntro').hidden=!setup;$('#labelDisplay').hidden=!setup;$('#authSubmit').textContent=setup?'Crear cuenta de administración':'Entrar';$('#authForm').dataset.setup='0';$('#authForm').reset()}
function showApp(){ $('#authPage').hidden=true;$('#shell').hidden=false; applyPermissions(); showPage('panel');startRealtime() }
function applyPermissions(){
 const isAdmin=admin(),ops=operations(),men=canMenu();
 $$('.admin-tab').forEach(el=>el.hidden=!isAdmin);
 $$('.admin-only').forEach(el=>el.hidden=!isAdmin);
 $$('.can-ops').forEach(el=>el.hidden=!ops);
 $$('.can-menu').forEach(el=>el.hidden=!men);
 $('#dailyForm').querySelectorAll('input,select,button').forEach(el=>el.disabled=!men);
 $$('[data-page="reportes"]').forEach(el=>el.hidden=!(ops));
 $('#userLabel').textContent=state.user.display_name+' · '+({admin:'Administración',operacion:'Operación',cocina:'Cocina',consulta:'Consulta'}[state.user.role]||state.user.role);
}
async function init(){try{if(!supa){showAuth(false);$('#setupIntro').hidden=false;$('#setupIntro').textContent='Configuración pendiente: completa config.js y publica el sitio.';return;}const s=await api('/session');if(!s.authenticated){showAuth(s.needs_setup);return}state.csrf=s.csrf;state.user=s.user;await load(true);showApp()}catch(e){notify(e.message,true);showAuth(false)}}
async function load(force=false){if(loadInProgress)return;loadInProgress=true;
 try{const d=await api('/bootstrap');Object.assign(state,d);renderAll();if(page==='pedidos')await loadOrders();if(force)notify('Datos actualizados')}
 finally{loadInProgress=false}
}
function showPage(name){
 if((['inventario','proveedores','compras'].includes(name)||name==='ajustes'&&false)&&!admin()){notify('Solo disponible para administración',true);return}
 if(name==='reportes'&&!operations()){notify('Solo disponible para operación',true);return}
 page=name;$$('.page').forEach(el=>el.classList.toggle('active',el.id==='page-'+name));
 $$('[data-page]').forEach(el=>el.classList.toggle('active',el.dataset.page===name));
 window.scrollTo({top:0,behavior:'smooth'});
 if(name==='pedidos'){syncOrderDateForm();loadOrders();}
 else orderRequest?.abort();
 if(name==='compras')loadPurchases();if(name==='inventario')loadMovements();if(name==='reportes')loadReport();if(name==='ajustes'&&admin())loadUsers();
}
function renderAll(){
 $('#restaurantTitle').textContent=state.settings.restaurant_name||'Restaurante Los Girasoles';
 $('#dateLine').textContent=dayfmt(state.today).toUpperCase()+' · CONTROL OPERATIVO';
 $('#demoFlag').hidden=state.settings.demo!=='1';
 $('#banner').hidden=state.settings.demo!=='1';
 $('#banner').textContent='MODO DEMOSTRACIÓN: platillos, precios, ingredientes y proveedor son ficticios. Verifica y reemplaza estos datos antes de usar el sistema con clientes.';
 renderDashboard();renderKitchen();renderMenu();renderInventory();renderSuppliers();renderSettings();
}
const info=(message)=>`<div class="empty">${esc(message)}</div>`;
const pill=s=>`<span class="pill ${esc(s)}">${esc(pretty[s]||s)}</span>`;
const orderLine=o=>`<div class="order-card" data-order-status="${esc(o.status)}"><div class="order-main"><div class="order-head"><strong>${esc(o.code)}</strong>${pill(o.status)}</div><div class="order-description">${esc(o.summary||'Sin detalle')}</div><div class="order-meta"><span>${orderDateTime.format(new Date(o.created_at))}</span><span>${esc(pretty[o.channel])}</span><span>${esc(pretty[o.delivery])}</span>${o.customer?`<span>${esc(o.customer)}</span>`:''}</div></div><div class="order-side"><div class="order-price">${money(o.total_cents)}</div><button class="btn btn-outline btn-small" data-action="details" data-id="${o.id}">Ver detalle</button></div></div>`;
function stat(label,value,foot='',appearance){
 const variant=appearance?` stat--${esc(appearance.tone)}`:'';
 const icon=appearance?`<span class="stat-icon" aria-hidden="true">${esc(appearance.icon)}</span>`:'';
 return `<div class="stat${variant}">${icon}<div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-foot">${esc(foot)}</div></div>`;
}
function renderDashboard(){
 const today=state.orders.filter(o=>o.created_at.startsWith(state.today));
 const live=today.filter(o=>['pendiente','preparando','listo'].includes(o.status));
 const due=today.filter(o=>o.status!=='cancelado').reduce((s,o)=>s+Math.max(0,o.total_cents-o.net_paid_cents),0);
 $('#statGrid').innerHTML=
  stat('Pedidos de hoy',today.length,'Registrados en el sistema',{tone:'orders',icon:'▤'})+
  stat('En proceso',live.length,'Pendientes, cocinando y listos',{tone:'progress',icon:'♨'})+
  stat('Entregados',today.filter(o=>o.status==='entregado').length,'Pedidos terminados',{tone:'delivered',icon:'✓'})+
  stat('Pendiente de cobro',money(due),'No incluye pedidos cancelados',{tone:'balance',icon:'$'});
 $('#queueMini').innerHTML=live.length?live.slice(0,7).map(o=>`<div class="list-row"><div><strong>${esc(o.code)}</strong><small>${esc(o.summary||'')} · ${time(o.created_at)}</small></div>${pill(o.status)}</div>`).join(''):info('No hay pedidos en proceso.');
 const lows=state.inventory.filter(i=>i.active&&i.stock_milli<=i.min_milli);
 const note=[`<div class="list-row"><div><strong>${state.daily?.published?'Menú del día publicado':'Menú del día sin publicar'}</strong><small>Dos guisados y componentes diarios</small></div>${pill(state.daily?.published?'listo':'pendiente')}</div>`,
 `<div class="list-row"><div><strong>${lows.length} insumos en mínimo</strong><small>Alertas de existencias configuradas</small></div><span class="tag">${admin()?'Revisar inventario':'Avisar encargado'}</span></div>`,
 `<div class="list-row"><div><strong>Control de inventario</strong><small>Descuento automático ${state.settings.inventory_auto==='1'?'activado':'desactivado'} (solo recetas completas)</small></div></div>`];
 $('#insights').innerHTML=note.join('');
 $('#recentOrders').innerHTML=today.slice(0,5).map(o=>`<div class="list-row"><div><strong>${esc(o.code)}</strong><small>${esc(o.summary||'')} · ${time(o.created_at)}</small></div>${pill(o.status)}</div>`).join('')||info('Todavía no hay pedidos registrados hoy.');
}
function activeOrderRange(){
 return orderRange||{from:state.today,to:state.today};
}
function syncOrderDateForm(){
 const {from,to}=$('#orderDateForm').elements;
 from.max=to.max=state.today;
 from.value=orderRange?.from||state.today;
 to.value=orderRange?.to||'';
}
function orderDayStart(day){
 const midnight=day+'T00:00:00';
 const offsetAt=date=>orderOffset.formatToParts(date).find(part=>part.type==='timeZoneName').value.slice(3)||'+00:00';
 const guess=new Date(midnight+offsetAt(new Date(midnight+'Z')));
 return new Date(midnight+offsetAt(guess)).toISOString();
}
async function fetchOrders(from,to,signal){
 const nextDay=new Date(to+'T00:00:00Z');
 nextDay.setUTCDate(nextDay.getUTCDate()+1);
 const start=orderDayStart(from),end=orderDayStart(nextDay.toISOString().slice(0,10));
 const orders=[];
 let lastId=null;
 while(!signal.aborted){
  let query=supa.from('pedidos')
   .select('id,code,created_at,status,total_cents,channel,delivery,customer,detalle_pedidos(id,qty,label)')
   .gte('created_at',start).lt('created_at',end).order('id',{ascending:false}).limit(250);
  if(lastId!==null)query=query.lt('id',lastId);
  const {data,error}=await query.abortSignal(signal);
  if(error)throw error;
  if(!data.length)break;
  for(const {detalle_pedidos,...order} of data){
   const summary=detalle_pedidos.sort((a,b)=>a.id-b.id).map(line=>line.qty+'× '+line.label).join(' • ');
   orders.push({...order,summary});
  }
  lastId=data[data.length-1].id;
 }
 return orders.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id-a.id);
}
async function loadOrders(){
 const {from,to}=activeOrderRange();
 const key=from+'/'+to;
 const {elements}=$('#orderDateForm');
 if(elements.from.max!==state.today){
  if(!orderRange&&elements.from.value===elements.from.max&&!elements.to.value)elements.from.value=state.today;
  elements.from.max=elements.to.max=state.today;
 }
 orderRequest?.abort();
 const request=new AbortController();
 orderRequest=request;
 if(orderResults?.error)orderResults=null;
 renderOrders();
 try{
  const items=await fetchOrders(from,to,request.signal);
  if(request.signal.aborted)return;
  orderResults={key,items};
 }catch{
  if(request.signal.aborted)return;
  orderResults={key,error:true};
 }
 renderOrders();
}
function renderOrders(){
 const list=$('#ordersList');
 const {from,to}=activeOrderRange();
 if(orderResults?.key!==from+'/'+to){list.innerHTML=info('Cargando pedidos…');return;}
 if(orderResults.error){list.innerHTML=info('No se pudieron cargar los pedidos. Vuelve a pulsar Consultar para reintentar.');return;}
 const term=$('#orderSearch').value.trim().toLowerCase(),status=$('#orderStatusFilter').value,channel=$('#orderChannelFilter').value;
 const results=orderResults.items.filter(o=>(!term||[o.code,o.customer,o.summary].some(x=>(x||'').toLowerCase().includes(term)))&&(!status||o.status===status)&&(!channel||o.channel===channel));
 list.innerHTML=results.length?results.map(orderLine).join(''):info(orderResults.items.length?'No hay pedidos con esos filtros.':'No hay pedidos registrados en las fechas seleccionadas.');
}
function elapsedSinceOrder(createdAt){
 const timestamp=new Date(createdAt).getTime();if(!Number.isFinite(timestamp))return 'hora por confirmar';
 const elapsed=Math.max(0,Date.now()-timestamp);
 const minutes=Math.floor(elapsed/60000);
 if(minutes<1)return 'Pedido recién entró';
 if(minutes<60)return `Pedido hace ${minutes} min`;
 const hours=Math.floor(minutes/60);
 if(hours<24)return `Pedido hace ${hours} h ${minutes%60} min`;
 const days=Math.floor(hours/24);
 return `Pedido hace ${days} d ${hours%24} h`;
}
function kitchenCard(o,kind){
 let actions='';if(kitchen()){
 if(kind==='pendiente')actions=`<div class="flex-actions"><button class="btn btn-primary btn-small" data-action="start" data-id="${o.id}" data-station="1">Estufa 1</button><button class="btn btn-outline btn-small" data-action="start" data-id="${o.id}" data-station="2">Estufa 2</button></div>`;
 if(kind==='preparando')actions=`<button class="btn btn-primary btn-small" data-action="next-status" data-id="${o.id}" data-status="listo">Marcar listo ✓</button>`;
 if(kind==='listo')actions=`<button class="btn btn-primary btn-small" data-action="next-status" data-id="${o.id}" data-status="entregado">Marcar entregado ✓</button>`;
 }
 return `<div class="k-card" data-order-status="${esc(kind)}"><div class="k-card-top"><strong>${esc(o.code)}</strong><span class="k-elapsed" data-created-at="${esc(o.created_at)}">${elapsedSinceOrder(o.created_at)}</span></div><div class="menu-lines">${esc(o.summary||'Sin detalle de platillos')}</div><div class="k-context"><span>${esc(pretty[o.delivery]||'Entrega por confirmar')}</span><span>${esc(pretty[o.channel]||'Origen por confirmar')}</span>${o.station?`<strong>Estufa ${o.station}</strong>`:''}${o.customer?`<span>${esc(o.customer)}</span>`:''}</div>${o.line_notes?`<div class="accent-note"><b>Indicaciones por platillo:</b> ${esc(o.line_notes)}</div>`:''}${o.note?`<div class="accent-note">${esc(o.note)}</div>`:''}${o.inventory_warning&&kind!=='pendiente'?`<div class="small muted">Inventario: ${esc(o.inventory_warning)}</div>`:''}${actions}<button class="btn btn-text btn-small" data-action="details" data-id="${o.id}">Ver indicaciones →</button></div>`
}
function renderKitchen(){
 const lanes=[
  {status:'pendiente',target:'kPending',count:'pendingCount',items:state.orders.filter(x=>x.status==='pendiente')},
  {status:'preparando',target:'kStation1',count:'station1Count',items:state.orders.filter(x=>x.status==='preparando'&&Number(x.station)===1)},
  {status:'preparando',target:'kStation2',count:'station2Count',items:state.orders.filter(x=>x.status==='preparando'&&Number(x.station)===2)},
  {status:'listo',target:'kReady',count:'readyCount',items:state.orders.filter(x=>x.status==='listo')}
 ];
 for(const {status,target,count,items} of lanes){
  const o=items.sort((a,b)=>a.id-b.id);
  $('#'+count).textContent=o.length+' '+(o.length===1?'pedido':'pedidos');$('#'+target).innerHTML=o.length?o.map(x=>kitchenCard(x,status)).join(''):info(status==='listo'?'Nada esperando para salir.':'Sin pedidos por ahora.');
 }
}
function renderDailyPreview(){
 const f=$('#dailyForm');if(!f)return;
 const pick=name=>f.elements[name].selectedOptions[0]?.textContent||'Por definir';
 const price=Number(f.elements.price.value),priceLabel=Number.isFinite(price)&&price>0?money(pesos(price)):'Precio por confirmar';
 const details=[['Sopa',f.elements.soup.value],['Guisado A',pick('option_a'),f.elements.available_a.checked],['Guisado B',pick('option_b'),f.elements.available_b.checked],['Agua',f.elements.drink.value],['Postre',f.elements.dessert.value]]
  .filter(([,value])=>value&&value!=='Seleccionar guisado')
  .map(([label,value,available])=>`<div class="preview-line"><span>${esc(label)}</span><strong>${esc(value)}${available===false?'<em class="preview-unavailable">No disponible</em>':''}</strong></div>`).join('');
 const availability=[['A',f.elements.available_a.checked],['B',f.elements.available_b.checked]];
 const dirty=!!f.dataset.menuDirty,published=!!state.daily?.published;
 const previewState=dirty?(f.elements.published.checked?'Cambios sin guardar':'Borrador sin guardar'):(published?'Publicado':'Borrador');
 $('#dailyPreview').innerHTML=`<div class="preview-top"><span class="preview-day">${esc(dayfmt(state.today))}</span><span class="pill ${published&&!dirty?'listo':'pendiente'}">${esc(previewState)}</span></div><div class="preview-price">${esc(priceLabel)}</div><div class="preview-lines">${details||'<p class="preview-empty">Al capturar el menú, sus platillos aparecerán aquí.</p>'}</div><div class="preview-bottom"><span>${availability.filter(([,active])=>active).length} guisados disponibles</span><span>Comida corrida</span></div>`;
}
function renderMenu(){
 $('#menuDay').textContent=dayfmt(state.today);$('#dailyState').textContent=state.daily?.published?'Publicado':'Sin publicar';$('#dailyState').className='pill '+(state.daily?.published?'listo':'pendiente');
 const f=$('#dailyForm');const d=state.daily;
 f.elements.price.value=d?d.price_cents/100:'';f.elements.soup.value=d?.soup||'';
 f.elements.drink.value=d?.drink||'';f.elements.dessert.value=d?.dessert||'';
 for(const field of ['option_a','option_b']){
 f.elements[field].innerHTML='<option value="">Seleccionar guisado</option>'+state.products.filter(p=>p.category==='guisado'&&p.active).map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
 f.elements[field].value=d?.[field]||'';
 }
 f.elements.available_a.checked=!!(d?.available_a??true);
 f.elements.available_b.checked=!!(d?.available_b??true);
 f.elements.published.checked=!!d?.published;
 delete f.dataset.menuDirty;
 renderDailyPreview();
 if(!state.products.some(p=>p.id===productPreviewId))productPreviewId=state.products.find(p=>p.active)?.id||state.products[0]?.id||null;
 $('#productsList').innerHTML=state.products.length?state.products.map(p=>`<div class="list-row menu-product-row"><div><button class="product-select ${p.id===productPreviewId?'active':''}" type="button" data-action="preview-product" data-id="${p.id}" aria-pressed="${p.id===productPreviewId}"><strong>${esc(p.name)}</strong></button><small>${esc(p.category)} · ${p.active?(p.availability?'Disponible':'Agotado'):'Desactivado'}${p.notes?' · '+esc(p.notes):''}</small></div><div class="col-actions"><span class="amount">${p.price_cents?money(p.price_cents):(p.category==='guisado'?'Incluido en menú':'Sin precio')}</span>${admin()&&p.category!=='guisado'?`<button class="btn btn-outline btn-small" data-action="recipe" data-id="${p.id}">Receta</button>`:''}${canMenu()?`<button class="btn btn-outline btn-small" data-action="edit-product" data-id="${p.id}">Editar</button>`:''}</div></div>`).join(''):info('Agrega productos a la carta y dos guisados para comenzar.');
 renderProductPreview();
}
function renderProductPreview(){
 const p=state.products.find(item=>item.id===productPreviewId);
 const edit=$('#productPreviewEdit');
 edit.hidden=!p||!canMenu();
 if(!p){
  $('#productPreviewCategory').textContent='CATÁLOGO';
  $('#productPreviewName').textContent='Elige un platillo del catálogo';
  $('#productPreviewNotes').textContent='Cuando agregues un producto, aquí podrás revisar su ficha.';
  $('#productPreviewPrice').textContent='—';
  $('#productPreviewAvailability').textContent='Sin selección';
  $('#productPreviewAvailability').className='pill';
  return;
 }
 $('#productPreviewCategory').textContent=String(p.category||'Producto').toLocaleUpperCase('es-MX');
 $('#productPreviewName').textContent=p.name;
 $('#productPreviewNotes').textContent=p.notes||'Sin descripción; agrega detalles desde Editar platillo.';
 $('#productPreviewPrice').textContent=p.price_cents?money(p.price_cents):(p.category==='guisado'?'Incluido en menú':'Precio por confirmar');
 const available=!!p.active&&!!p.availability;
 $('#productPreviewAvailability').textContent=available?'Disponible':'No disponible';
 $('#productPreviewAvailability').className='pill '+(available?'listo':'low');
 edit.dataset.id=p.id;
 $$('#productsList [data-action="preview-product"]').forEach(button=>{
  const active=Number(button.dataset.id)===p.id;
  button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
 });
}
function filterInventory(items,search,filter){
 const term=String(search||'').trim().toLocaleLowerCase('es-MX');
 return items.filter(item=>{
  if(!item.active)return false;
  const low=item.stock_milli<=item.min_milli;
  const matchesSearch=!term||`${item.name||''} ${item.unit||''}`.toLocaleLowerCase('es-MX').includes(term);
  return matchesSearch&&(filter==='low'?low:filter==='ok'?!low:true);
 });
}
function renderInventory(){
 const items=state.inventory.filter(i=>i.active),lows=items.filter(i=>i.stock_milli<=i.min_milli);
 $('#inventoryLowCount').textContent=lows.length+' bajo mínimo';
 $('#inventoryAllCount').textContent=items.length;
 $('#inventoryFilterLowCount').textContent=lows.length;
 $('#inventoryOkCount').textContent=items.length-lows.length;
 const visible=filterInventory(state.inventory,$('#inventorySearch').value,inventoryFilter);
 $('#inventoryList').innerHTML=visible.length?visible.map(x=>{
  const low=x.stock_milli<=x.min_milli,watch=!low&&x.min_milli>0&&x.stock_milli<=x.min_milli*1.5;
  const ratio=x.min_milli>0?Math.max(0,Math.min(100,x.stock_milli/x.min_milli*100)):(x.stock_milli>0?100:0);
  const level=low?'low':watch?'watch':'good';
  return `<div class="inventory-item ${level}"><div class="inventory-main"><div class="inventory-name-row"><strong>${esc(x.name)}</strong><span class="inventory-state ${level}">${low?'Bajo mínimo':watch?'Por vigilar':'En orden'}</span></div><div class="inventory-amount">${qfmt(x.stock_milli)} <small>${esc(x.unit)}</small></div><div class="bar-wrap inventory-bar" role="meter" aria-label="Existencia de ${esc(x.name)} respecto al mínimo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ratio)}"><div class="bar-fill ${level}" style="width:${ratio}%"></div></div><div class="inventory-meta">Mínimo ${qfmt(x.min_milli)} ${esc(x.unit)}</div></div><div class="inventory-actions">${low?`<button class="btn btn-primary btn-small" data-action="quick-movement" data-type="entrada" data-id="${x.id}">＋ Reponer</button>`:`<button class="btn btn-outline btn-small" data-action="quick-movement" data-type="merma" data-id="${x.id}">Registrar merma</button>`}<button class="btn btn-text btn-small" data-action="edit-ingredient" data-id="${x.id}">Editar</button></div></div>`
 }).join(''):info(items.length?'No hay insumos que coincidan con ese filtro.':'Todavía no se han dado de alta ingredientes.');
 $('#movementForm').elements.ingredient_id.innerHTML=items.map(x=>`<option value="${x.id}">${esc(x.name)} · ${esc(x.unit)}</option>`).join('');
}
function renderSuppliers(){
 $('#supplierList').innerHTML=state.suppliers.length?state.suppliers.map(p=>`<article class="card"><div class="card-head"><h3>${esc(p.name)}</h3><button class="btn btn-outline btn-small" data-action="edit-supplier" data-id="${p.id}">Editar</button></div><div class="order-meta"><span>${esc(p.contact||'Contacto no confirmado')}</span><span>${esc(p.phone||'Sin teléfono')}</span><span>${esc(p.email||'Sin correo')}</span><span>Plazo: ${p.lead_days} día(s)</span></div>${p.terms?`<p class="small muted">Condiciones: ${esc(p.terms)}</p>`:''}${p.notes?`<p class="small muted">Notas: ${esc(p.notes)}</p>`:''}</article>`).join(''):info('Aún no hay proveedores registrados.');
}
function renderSettings(){
 if(!admin())return;const f=$('#settingsForm');f.elements.restaurant_name.value=state.settings.restaurant_name||'';f.elements.inventory_auto.checked=state.settings.inventory_auto==='1';
}
function openModal(title,html,eyebrow='GESTIÓN'){if($('#modal').open)$('#modal').close();modalContext=null;$('#modalTitle').textContent=title;$('#modalEyebrow').textContent=eyebrow;$('#modalBody').innerHTML=html;$('#modal').showModal()}
function closeModal(){$('#modal').close();modalContext=null}
function productOpts(){
 let a=[];const d=state.daily;
 if(d?.published&&d.price_cents>0){
  for(const [key,av] of [['option_a','available_a'],['option_b','available_b']]){
   if(d[key]&&d[av]){const g=state.products.find(p=>p.id===d[key]);if(g)a.push(`<option value="daily:${g.id}">Comida corrida · ${esc(g.name)} — ${money(d.price_cents)}</option>`)}
  }
 }
 for(const p of state.products.filter(p=>p.active&&p.availability&&p.category!=='guisado'&&p.price_cents>0))a.push(`<option value="product:${p.id}">${esc(p.name)} — ${money(p.price_cents)}</option>`);
 return a.join('');
}
function newOrder(old){
 if(!operations()){notify('No tienes permiso para crear pedidos',true);return}
 draft=[];editOrderId=old?.id||null;
 if(old){draft=old.lines.map(x=>({kind:x.guisado_id?'daily':'product',product_id:x.product_id,guisado_id:x.guisado_id,qty:x.qty,note:x.note}))}
 openModal(old?'Editar pedido '+old.code:'Nuevo pedido',`<form id="orderForm" class="form-stack"><div class="form-grid"><label>Origen del pedido<select name="channel"><option value="salon">Salón</option><option value="telefono">Llamada</option><option value="whatsapp">WhatsApp (captura manual)</option></select></label><label>Tipo de entrega<select name="delivery"><option value="mesa">Comer aquí</option><option value="recoger">Para recoger</option><option value="domicilio">Domicilio</option></select></label></div>
 <div class="form-grid"><label>Nombre o referencia (opcional)<input name="customer" maxlength="100" placeholder="Mesa 3 / Cliente"></label><label>Contacto (opcional)<input name="contact" maxlength="100" placeholder="Solo si se necesita"></label></div><label>Dirección (obligatoria si es domicilio)<input name="address" maxlength="300" placeholder="Calle, número, referencias"></label><label>Notas generales para cocina o entrega<textarea name="note" maxlength="500" rows="2" placeholder="Sin cebolla, para las 14:00…"></textarea></label>
 <h3 class="modal-section">Platillos</h3><div class="mini-add"><select class="item-select" id="lineProduct">${productOpts()}</select><input id="lineQty" type="number" min="1" max="99" value="1" aria-label="Cantidad"><input id="lineNote" class="item-select" placeholder="Especificaciones del platillo" maxlength="280"><button type="button" class="btn btn-outline" data-action="add-line">＋ Agregar</button></div>
 <div id="draftLines" class="item-rows"></div><div class="total-line"><span>Total estimado</span><span id="draftTotal">$0.00</span></div><button class="btn btn-primary btn-full">${old?'Guardar cambios':'Registrar pedido'}</button></form>`,old?'EDICIÓN ANTES DE COCINAR':'CAPTURA MULTICANAL');
 const f=$('#orderForm');if(old){for(const k of ['channel','delivery','address','contact','note'])f.elements[k].value=old[k]||'';f.elements.customer.value=old.customer||''};
 renderDraft();
}
function priceOf(item){
 if(item.kind==='daily'){const g=state.products.find(p=>p.id===item.guisado_id);return {label:'Comida corrida · '+(g?.name||'Guisado'),price:state.daily?.price_cents||0}}
 const p=state.products.find(p=>p.id===item.product_id);return {label:p?.name||'Producto eliminado',price:p?.price_cents||0};
}
function renderDraft(){
 $('#draftLines').innerHTML=draft.map((x,i)=>{const p=priceOf(x);return `<div class="item-row"><div><strong>${x.qty}× ${esc(p.label)}</strong><small>${esc(x.note||'Sin observaciones')} · ${money(x.qty*p.price)}</small></div><button class="btn btn-danger btn-small" type="button" data-action="remove-line" data-index="${i}">Quitar</button></div>`}).join('')||info('Agrega al menos un platillo. Solo aparecen productos con precio confirmado.');
 $('#draftTotal').textContent=money(draft.reduce((s,i)=>s+priceOf(i).price*i.qty,0));
}
function addDraft(){
 const val=$('#lineProduct')?.value;if(!val){notify('Configura el menú o los precios primero',true);return}
 const [kind,id]=val.split(':'),qty=Number($('#lineQty').value);
 if(!Number.isInteger(qty)||qty<1||qty>99){notify('Cantidad inválida',true);return}
 draft.push({kind,product_id:kind==='product'?Number(id):null,guisado_id:kind==='daily'?Number(id):null,qty,note:$('#lineNote').value.trim()});
 $('#lineNote').value='';$('#lineQty').value=1;renderDraft();
}
async function saveOrder(ev){
 ev.preventDefault();if(!draft.length){notify('Agrega al menos un platillo',true);return}
 const data=Object.fromEntries(new FormData(ev.target));data.items=draft;
 const editing=editOrderId;
 let result;
 try{
  const path=editing?`/orders/${editing}/edit`:'/orders';
  result=await api(path,{method:'POST',body:data});
 }catch(e){notify(e.message,true);return;}
 closeModal();
 if(!editing){
  orderRange=null;
  $('#orderSearch').value=$('#orderStatusFilter').value=$('#orderChannelFilter').value='';
 }
 notify(editing?'Pedido actualizado':'Pedido '+result.order.code+' registrado');
 showPage('pedidos');
 load().catch(()=>notify('El pedido se guardó. No se pudo actualizar el resumen.',true));
}
async function details(id){
 try{const d=await api(`/orders/${id}`),o=d.order;modalContext={type:'detail',id};
 let statusControls='';
 if(kitchen()){
 if(o.status==='pendiente')statusControls=`<div class="flex-actions"><button class="btn btn-primary" data-action="start" data-id="${o.id}" data-station="1">Preparar · Estufa 1</button><button class="btn btn-outline" data-action="start" data-id="${o.id}" data-station="2">Preparar · Estufa 2</button></div>`;
 if(o.status==='preparando')statusControls=`<button class="btn btn-primary" data-action="next-status" data-id="${o.id}" data-status="listo">Marcar como listo</button>`;
 if(o.status==='listo')statusControls=`<button class="btn btn-primary" data-action="next-status" data-id="${o.id}" data-status="entregado">Marcar entregado</button>`;
 if(['pendiente','preparando','listo'].includes(o.status))statusControls+=` <button class="btn btn-danger" data-action="cancel-order" data-id="${o.id}">Cancelar pedido</button>`;
 }
 const lines=o.lines.map(x=>`<div class="list-row"><div><strong>${x.qty}× ${esc(x.label)}</strong><small>${esc(x.note||'Sin observaciones')}</small></div><span class="amount">${money(x.qty*x.price_cents)}</span></div>`).join('');
 const payrows=o.payments.map(x=>`<div class="list-row"><div><strong>${esc(x.method)}</strong><small>${time(x.created_at)}${x.reference?' · Ref. '+esc(x.reference):''}</small></div>${money(x.amount_cents)}</div>`).join('');
 const refundrows=o.refunds.map(x=>`<div class="list-row"><div><strong>Reembolso registrado · ${esc(x.method)}</strong><small>${time(x.created_at)}</small></div>− ${money(x.amount_cents)}</div>`).join('');
 let payActions=operations()&&o.status!=='cancelado'&&o.due_cents>0?`<form id="paymentForm" class="form-stack"><div class="form-grid"><label>Monto a registrar (MXN)<input name="amount" type="number" step="0.01" min="0.01" max="${o.due_cents/100}" value="${o.due_cents/100}" required></label><label>Medio<select name="method"><option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option></select></label></div><label>Referencia (opcional, sin datos de tarjeta)<input name="reference" maxlength="150" placeholder="Folio o nota de comprobación"></label><button class="btn btn-outline">Registrar pago comprobado</button></form>`:'';
 if(admin()&&o.net_paid_cents>0)payActions+=`<div class="divider"></div><form id="refundForm" class="form-stack"><h4>Registrar reembolso realizado</h4><div class="form-grid"><label>Importe (MXN)<input name="amount" type="number" step="0.01" min="0.01" max="${o.net_paid_cents/100}" value="${o.net_paid_cents/100}" required></label><label>Medio<select name="method"><option>efectivo</option><option>transferencia</option><option>tarjeta</option></select></label></div><label>Referencia de devolución<input name="reference" maxlength="150" placeholder="Comprobante del reembolso"></label><button class="btn btn-danger">Registrar reembolso</button></form>`;
 openModal('Pedido '+o.code,`<div class="order-head">${pill(o.status)} <span class="tag">${esc(pretty[o.channel])} · ${esc(pretty[o.delivery])}</span> ${o.station?`<span class="tag">Estufa ${o.station}</span>`:''}</div>
 <div class="order-meta"><span>Creado: ${esc(o.created_at.replace('T',' ').slice(0,16))}</span><span>Capturado por: ${esc(o.operator)}</span></div>
 <div class="stack small muted">${o.customer?`<div><b>Referencia:</b> ${esc(o.customer)}</div>`:''}${o.contact?`<div><b>Contacto:</b> ${esc(o.contact)}</div>`:''}${o.address?`<div><b>Domicilio:</b> ${esc(o.address)}</div>`:''}${o.note?`<div><b>Indicaciones:</b> ${esc(o.note)}</div>`:''}</div>
 <h3 class="modal-section">Detalle del pedido</h3>${lines}<div class="total-line"><span>Total del pedido</span><span>${money(o.total_cents)}</span></div>
 ${o.inventory_warning?`<div class="notice" style="margin-top:12px">Inventario: ${esc(o.inventory_warning)}</div>`:''}
 <h3 class="modal-section">Seguimiento</h3><div class="flex-actions">${statusControls}${operations()&&o.status==='pendiente'?`<button class="btn btn-outline" data-action="edit-order" data-id="${o.id}">✎ Editar pedido</button>`:''}<button class="btn btn-outline" data-action="print">Imprimir pantalla</button></div>
 <div class="history" style="margin-top:14px">${o.events.map(e=>`<div><b>${esc(e.event)}</b> · ${esc(e.detail)}<br><small>${esc(e.created_at.replace('T',' ').slice(0,16))} · ${esc(e.display_name||'Sistema')}</small></div>`).join('')}</div>
 <h3 class="modal-section">Cobros y comprobación</h3><div class="list-row"><div><strong>Cobrado neto: ${money(o.net_paid_cents)}</strong><small>${o.status==='cancelado'?'Reembolso pendiente: '+money(o.refund_pending_cents):'Por cobrar: '+money(o.due_cents)}</small></div></div>${payrows}${refundrows}${payActions}
 <p class="footer-note">Los pagos son registros internos de operaciones comprobadas, no cargos bancarios automáticos. Al cancelar un pedido cobrado, registra manualmente su reembolso.</p>`, 'HISTORIAL Y OPERACIÓN');modalContext={type:'detail',id};
 }catch(e){notify(e.message,true)}
}
async function setStatus(id,status,station=null){
 if(status==='cancelado'&&!confirm('¿Cancelar este pedido? Los pagos existentes no se reembolsan automáticamente.'))return;
 try{await api(`/orders/${id}/status`,{method:'POST',body:{status,station}});if($('#modal').open)closeModal();await load();notify('Pedido actualizado: '+pretty[status]);}
 catch(e){notify(e.message,true)}
}
function productModal(p){
 openModal(p?'Editar platillo':'Agregar producto',`<form id="productForm" class="form-stack"><input type="hidden" name="id" value="${p?.id||''}"><label>Nombre<input name="name" required maxlength="120" value="${esc(p?.name||'')}" placeholder="Ej. Sopa de verduras"></label><label>Tipo<select name="category"><option value="carta">A la carta</option><option value="guisado">Guisado del menú diario</option><option value="bebidas">Bebidas</option><option value="postres">Postres</option><option value="extras">Extras</option></select></label><label>Precio (MXN) · guisados pueden valer $0 porque van incluidos<input name="price" required type="number" min="0" step="0.01" value="${p?p.price_cents/100:''}" placeholder="Sin precio confirmado no se puede vender"></label><label>Notas<input name="notes" maxlength="350" value="${esc(p?.notes||'')}" placeholder="Descripción, alérgenos por validar…"></label><label class="check"><input type="checkbox" name="active" ${!p||p.active?'checked':''}> Activo</label><label class="check"><input type="checkbox" name="availability" ${!p||p.availability?'checked':''}> Disponible</label><button class="btn btn-primary">Guardar producto</button></form>`,'CATÁLOGO EDITABLE');$('#productForm').elements.category.value=p?.category||'carta';
}
async function recipeModal(pid){
 if(!admin())return;
 const p=state.products.find(x=>x.id===pid);
 if(!p||p.category==='guisado')throw Error('Producto no apto para receta');
 if(!state.inventory.length)throw Error('Primero agrega los ingredientes al inventario');
 const d=await api(`/recipes/${pid}`);recipeProductId=pid;recipeDraft=d.recipe.map(x=>({ingredient_id:x.ingredient_id,qty_milli:x.qty_milli}));
 openModal('Receta: '+p.name,`<form id="recipeForm" class="form-stack"><p class="small muted">Cantidad de cada ingrediente para <b>una unidad</b> del platillo. Solo anota cantidades verificadas con cocina. La receta es opcional.</p><div class="mini-add"><select id="rIngredient" class="item-select">${state.inventory.filter(x=>x.active).map(x=>`<option value="${x.id}">${esc(x.name)} (${esc(x.unit)})</option>`).join('')}</select><input id="rQty" type="number" min="0.001" step="0.001" placeholder="Cantidad"><button class="btn btn-outline" type="button" data-action="add-recipe-line">＋ Agregar</button></div><div id="recipeDraftList" class="item-rows"></div><div class="notice small">Las recetas de comida corrida (sopa, agua, postre y guisado variables) se llevan con movimientos manuales hasta disponer de una ficha validada por día.</div><button class="btn btn-primary">Guardar receta verificada</button></form>`,'CONOCIMIENTO DE COCINA');
 renderRecipeDraft();
}
function renderRecipeDraft(){
 $('#recipeDraftList').innerHTML=recipeDraft.map((x,i)=>{const a=state.inventory.find(y=>y.id===x.ingredient_id);return `<div class="item-row"><div><strong>${esc(a?.name||'Ingrediente')}</strong><small>${qfmt(x.qty_milli)} ${esc(a?.unit||'')} por platillo</small></div><button class="btn btn-danger btn-small" type="button" data-action="remove-recipe-line" data-index="${i}">Quitar</button></div>`}).join('')||info('Sin receta configurada; no se descontará automáticamente.');
}
function ingredientModal(p){
 openModal(p?'Editar mínimo del ingrediente':'Nuevo ingrediente',`<form id="ingredientForm" class="form-stack"><input name="id" type="hidden" value="${p?.id||''}"><label>Ingrediente<input name="name" value="${esc(p?.name||'')}" maxlength="120" required></label><label>Unidad de medida<select name="unit"><option value="kg">Kilogramos</option><option value="g">Gramos</option><option value="L">Litros</option><option value="ml">Mililitros</option><option value="pieza">Piezas</option><option value="paquete">Paquetes</option></select></label><div class="form-grid"><label>Existencia inicial${p?' (no modificable aquí)':''}<input name="stock" type="number" min="0" step="0.001" value="${p?qfmt(p.stock_milli).replaceAll(',',''):0}" ${p?'disabled':''} required></label><label>Existencia mínima<input name="minimum" type="number" min="0" step="0.001" value="${p?p.min_milli/1000:0}" required></label></div><p class="small muted">Usa el formulario de movimientos para sumar, restar o ajustar la existencia. Las unidades no se pueden cambiar después del alta.</p><button class="btn btn-primary">Guardar ingrediente</button></form>`,'ABASTECIMIENTO');
 $('#ingredientForm').elements.unit.value=p?.unit||'kg';if(p)$('#ingredientForm').elements.unit.disabled=true;
}
function supplierModal(p){
 openModal(p?'Editar proveedor':'Nuevo proveedor',`<form id="supplierForm" class="form-stack"><input type="hidden" name="id" value="${p?.id||''}"><label>Nombre del proveedor<input name="name" required maxlength="120" value="${esc(p?.name||'')}"></label><div class="form-grid"><label>Contacto<input name="contact" maxlength="120" value="${esc(p?.contact||'')}"></label><label>Teléfono<input name="phone" maxlength="65" value="${esc(p?.phone||'')}"></label></div><label>Correo<input name="email" type="email" maxlength="140" value="${esc(p?.email||'')}"></label><label>Plazo estimado en días<input type="number" name="lead_days" min="0" max="365" value="${p?.lead_days||0}"></label><label>Condiciones de pago / suministro<textarea name="terms" maxlength="240">${esc(p?.terms||'')}</textarea></label><label>Notas<textarea name="notes" maxlength="500">${esc(p?.notes||'')}</textarea></label><button class="btn btn-primary">Guardar proveedor</button></form>`,'PROVEEDORES');
}
function newPurchase(){purchaseDraft=[];if(!state.suppliers.length||!state.inventory.length){notify('Primero registra un proveedor e ingredientes',true);return}
 openModal('Crear orden de compra',`<form id="purchaseForm" class="form-stack"><label>Proveedor<select name="supplier_id">${state.suppliers.filter(p=>p.active).map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Notas para el abastecimiento<textarea name="notes" maxlength="350" placeholder="Condiciones, entrega acordada, etc."></textarea></label><h3>Ingredientes por comprar</h3><div class="mini-add"><select id="pIngredient" class="item-select">${state.inventory.filter(i=>i.active).map(i=>`<option value="${i.id}">${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select><input id="pQty" type="number" step="0.001" min="0.001" placeholder="Cantidad"><input id="pPrice" class="item-select" type="number" step="0.01" min="0" placeholder="Precio por unidad (MXN)"><button class="btn btn-outline" type="button" data-action="add-purchase-line">＋ Agregar</button></div><div id="purchaseDraftList" class="item-rows"></div><div class="total-line"><span>Total estimado</span><span id="purchaseTotal">$0.00</span></div><button class="btn btn-primary">Guardar borrador de compra</button></form>`,'COMPRA A PROVEEDOR');renderPurchaseDraft();
}
function renderPurchaseDraft(){
 $('#purchaseDraftList').innerHTML=purchaseDraft.map((x,i)=>{const p=state.inventory.find(y=>y.id===x.ingredient_id);return `<div class="item-row"><div><b>${esc(p?.name||'Ingrediente')}</b><small>${qfmt(x.qty_milli)} ${esc(p?.unit||'')} × ${money(x.unit_price_cents)} por unidad</small></div><button class="btn btn-danger btn-small" data-action="remove-purchase-line" data-index="${i}">Quitar</button></div>`}).join('')||info('Agrega ingredientes a la orden.');
 $('#purchaseTotal').textContent=money(purchaseDraft.reduce((s,x)=>s+Math.round(x.qty_milli*x.unit_price_cents/1000),0));
}
async function loadPurchases(){if(!admin())return;
 try{const d=await api('/purchases');$('#purchaseList').innerHTML=d.purchases.length?d.purchases.map(p=>{
 const buttons=p.status==='borrador'?`<button class="btn btn-outline btn-small" data-action="purchase-state" data-id="${p.id}" data-status="enviado">Marcar enviada</button><button class="btn btn-danger btn-small" data-action="purchase-state" data-id="${p.id}" data-status="cancelado">Cancelar</button>`:p.status==='enviado'?`<button class="btn btn-primary btn-small" data-action="purchase-state" data-id="${p.id}" data-status="recibido">Confirmar recepción de mercancía</button><button class="btn btn-danger btn-small" data-action="purchase-state" data-id="${p.id}" data-status="cancelado">Cancelar</button>`:'';
 return `<article class="card"><div class="card-head"><h3>OC-${p.id} · ${esc(p.supplier_name)}</h3>${pill(p.status)}</div><div class="order-meta"><span>${esc(p.created_at.slice(0,16).replace('T',' '))}</span><span>${money(p.total_cents)} estimados</span></div><div class="stack">${p.lines.map(x=>`<div class="list-row"><span>${qfmt(x.qty_milli)} ${esc(x.unit)} · ${esc(x.name)}</span><b>${money(Math.round(x.qty_milli*x.unit_price_cents/1000))}</b></div>`).join('')}</div>${p.notes?`<p class="small muted">${esc(p.notes)}</p>`:''}<div class="flex-actions">${buttons}</div></article>`
 }).join(''):info('Todavía no hay órdenes de compra.');}
 catch(e){notify(e.message,true)}
}
async function loadMovements(){if(!admin())return;
 try{const d=await api('/stock-movements');$('#movementList').innerHTML=d.movements.map(x=>`<div class="list-row"><div><b>${esc(x.name)}</b><small>${esc(x.reason)} · ${esc(x.reference)} · ${esc(x.created_at.slice(0,16).replace('T',' '))}</small></div><strong>${x.delta_milli>0?'+':''}${qfmt(x.delta_milli)} ${esc(x.unit)}</strong></div>`).join('')||info('Aún no hay movimientos de inventario.')}
 catch(e){notify(e.message,true)}
}
async function loadReport(){if(!operations())return;
 const f=$('#reportForm');if(!f.elements.from.value){f.elements.from.value=state.today;f.elements.to.value=state.today}
 try{const q=new URLSearchParams({from:f.elements.from.value,to:f.elements.to.value});reportData=await api('/reports?'+q);renderReport()}
 catch(e){notify(e.message,true)}
}
function renderReport(){const r=reportData;if(!r)return;
 $('#reportStats').innerHTML=stat('Pedidos registrados',r.orders,'Incluye cancelados')+stat('Importe de pedidos',money(r.amount_cents),'Excluye cancelados')+stat('Cobrado neto',money(r.collected_cents),'Pagos registrados menos reembolsos')+stat('Por cobrar',money(r.receivable_cents),'No incluye cancelados');
 const keys=[['salon','Salón'],['telefono','Teléfono'],['whatsapp','WhatsApp']];
 $('#channelReport').innerHTML=keys.map(([id,n])=>`<div class="list-row"><div><strong>${n}</strong><div class="bar-wrap"><div class="bar-fill" style="width:${r.orders?100*r.channels[id]/r.orders:0}%"></div></div></div><b>${r.channels[id]}</b></div>`).join('')+`<p class="footer-note">${r.cancelled} cancelados · ${r.delivered} entregados · Reembolsos pendientes: ${money(r.refund_pending_cents)}</p>`;
 $('#topProducts').innerHTML=r.top_products.length?r.top_products.map(x=>`<div class="list-row"><div><strong>${esc(x.label)}</strong></div><b>${x.qty} unidades</b></div>`).join(''):info('Sin ventas registradas en el periodo');
 const days=Object.entries(r.daily),peak=Math.max(1,...days.flatMap(([,x])=>[Number(x.amount_cents)||0,Number(x.expenses_cents)||0]));
 const chartWidth=Math.max(620,days.length*78);
 $('#dailyReport').innerHTML=days.length?`<div class="finance-chart-scroll"><div class="finance-chart" role="list" style="min-width:${chartWidth}px">${days.map(([d,x])=>{const sales=Number(x.amount_cents)||0,expenses=Number(x.expenses_cents)||0,salesHeight=Math.round(sales/peak*100),expenseHeight=Math.round(expenses/peak*100);return `<div class="finance-day" role="listitem"><div class="finance-bars"><div class="finance-bar sales" style="height:${salesHeight}%" title="Venta capturada: ${money(sales)}" role="meter" aria-label="Venta capturada ${money(sales)}" aria-valuemin="0" aria-valuemax="${peak}" aria-valuenow="${sales}"></div><div class="finance-bar expenses" style="height:${expenseHeight}%" title="Mercancía recibida: ${money(expenses)}" role="meter" aria-label="Mercancía recibida ${money(expenses)}" aria-valuemin="0" aria-valuemax="${peak}" aria-valuenow="${expenses}"></div></div><span class="finance-date">${esc(d)}</span><div class="finance-values"><span>V ${money(sales)}</span><span>M ${money(expenses)}</span></div></div>`}).join('')}</div></div>`:info('Todavía no hay movimientos en estas fechas.');
}
async function loadUsers(){if(!admin())return;
 try{const r=await api('/users');$('#usersList').innerHTML=r.users.map(u=>`<div class="list-row"><div><b>${esc(u.display_name)}</b><small>${esc(u.username)}</small></div><div class="flex-actions"><select data-role-id="${esc(u.id)}" ${u.id===state.user.id?'disabled':''}><option value="consulta" ${u.role==='consulta'?'selected':''}>Consulta</option><option value="operacion" ${u.role==='operacion'?'selected':''}>Operación</option><option value="cocina" ${u.role==='cocina'?'selected':''}>Cocina</option><option value="admin" ${u.role==='admin'?'selected':''}>Admin</option></select><button class="btn btn-outline btn-small" data-action="save-role" data-uid="${esc(u.id)}" ${u.id===state.user.id?'disabled':''}>Guardar</button></div></div>`).join('')}
 catch(e){notify(e.message,true)}
}
function formObj(form){return Object.fromEntries(new FormData(form))}
async function submit(ev){
 const f=ev.target;if(!f.id)return;ev.preventDefault();let data=formObj(f);
 try{
  if(f.id==='authForm'){
   const r=await api('/login',{method:'POST',body:data});state.csrf=r.csrf;
   const s=await api('/session');state.csrf=s.csrf;state.user=s.user;await load();showApp();notify('Bienvenido/a');return;
  }
  if(f.id==='orderDateForm'){
   const {from,to}=data;
   if(!from||from>state.today||to>state.today)throw Error('Elige fechas hasta el día de hoy.');
   if(to&&to<from)throw Error('La fecha Hasta debe ser igual o posterior a Desde.');
   orderRange=from===state.today&&(!to||to===from)?null:{from,to:to||from};
   return loadOrders();
  }
  if(f.id==='orderForm'){await saveOrder(ev);return}
  if(f.id==='paymentForm'||f.id==='refundForm'){
   const id=modalContext?.id;if(!id)throw Error('Falta pedido');
   if(!confirm('¿Confirmas que el dinero se '+(f.id==='paymentForm'?'recibió':'devolvió')+' realmente? El sistema solo registra la operación.'))return;
   await api(`/orders/${id}/${f.id==='paymentForm'?'payments':'refunds'}`,{method:'POST',body:{method:data.method,amount_cents:pesos(data.amount),reference:data.reference}});
   await load();notify(f.id==='paymentForm'?'Pago registrado':'Reembolso registrado');await details(id);return;
  }
  if(f.id==='productForm'){
   await api('/products',{method:'POST',body:{id:data.id||null,name:data.name,category:data.category,price_cents:pesos(data.price),notes:data.notes,active:!!data.active,availability:!!data.availability}});
   closeModal();await load();notify('Catálogo actualizado');return;
  }
  if(f.id==='recipeForm'){
   await api(`/recipes/${recipeProductId}`,{method:'POST',body:{lines:recipeDraft.map(x=>({ingredient_id:x.ingredient_id,qty:(x.qty_milli/1000).toFixed(3)}))}});
   closeModal();notify('Receta guardada');return;
  }
  if(f.id==='ingredientForm'){
   await api('/ingredients',{method:'POST',body:{id:data.id||null,name:data.name,unit:data.unit||state.inventory.find(p=>p.id===Number(data.id))?.unit,stock:data.id?0:data.stock,minimum:data.minimum}});
   closeModal();await load();notify('Ingrediente guardado');await loadMovements();return;
  }
  if(f.id==='supplierForm'){
   await api('/suppliers',{method:'POST',body:data});closeModal();await load();notify('Proveedor guardado');return;
  }
  if(f.id==='dailyForm'){
   await api('/daily-menu',{method:'POST',body:{day:state.today,price_cents:pesos(data.price),soup:data.soup,drink:data.drink,dessert:data.dessert,option_a:data.option_a,option_b:data.option_b,available_a:!!data.available_a,available_b:!!data.available_b,published:!!data.published}});
   await load();notify('Menú diario guardado');return;
  }
  if(f.id==='movementForm'){
   await api('/stock-movements',{method:'POST',body:data});f.reset();await load();await loadMovements();notify('Inventario actualizado');return;
  }
  if(f.id==='purchaseForm'){
   if(!purchaseDraft.length)throw Error('Agrega ingredientes a la compra');
   await api('/purchases',{method:'POST',body:{supplier_id:Number(data.supplier_id),notes:data.notes,lines:purchaseDraft.map(x=>({ingredient_id:x.ingredient_id,qty:(x.qty_milli/1000).toFixed(3),unit_price_cents:x.unit_price_cents}))}});
   closeModal();await loadPurchases();notify('Compra creada en borrador');return;
  }
  if(f.id==='reportForm'){await loadReport();return}
  if(f.id==='settingsForm'){await api('/settings',{method:'POST',body:{restaurant_name:data.restaurant_name,inventory_auto:!!data.inventory_auto}});await load();notify('Configuración guardada');return}
  if(f.id==='passwordForm'){await api('/change-password',{method:'POST',body:data});f.reset();notify('Contraseña cambiada');return}
  if(f.id==='userForm'){await api('/users',{method:'POST',body:data});f.reset();await loadUsers();notify('Usuario creado');return}
 }catch(e){notify(e.message,true)}
}
async function click(ev){
 const p=ev.target.closest('[data-page]');if(p){ev.preventDefault();if(p.dataset.page)showPage(p.dataset.page);if($('#moreDialog').open)$('#moreDialog').close();return}
 const b=ev.target.closest('[data-action]');if(!b)return;
 ev.preventDefault();const id=Number(b.dataset.id);const act=b.dataset.action;
 try{
  if(act==='close-modal')return closeModal();
  if(act==='close-more')return $('#moreDialog').close();
  if(act==='more'){
   const pages=[['panel','Resumen'],['pedidos','Pedidos'],['cocina','Cocina'],['menu','Menú'],['inventario','Inventario'],['proveedores','Proveedores'],['compras','Compras'],['reportes','Reportes'],['ajustes','Ajustes']];
   $('#moreGrid').innerHTML=pages.filter(([x])=>(admin()||!['inventario','proveedores','compras'].includes(x))&&(operations()||x!=='reportes')).map(([x,y])=>`<button data-page="${x}">${y}</button>`).join('');return $('#moreDialog').showModal();
  }
  if(act==='reload'){await load(true);if(page==='inventario')await loadMovements();return}
  if(act==='logout'){
   await api('/logout',{method:'POST'});state.user=null;state.csrf='';
   orderRange=null;orderResults=null;orderRequest?.abort();
   return showAuth(false);
  }
  if(act==='orders-today'){orderRange=null;syncOrderDateForm();return loadOrders();}
  if(act==='new-order')return newOrder();
  if(act==='add-line')return addDraft();
  if(act==='remove-line'){draft.splice(Number(b.dataset.index),1);return renderDraft()}
  if(act==='details')return details(id);
  if(act==='preview-product'){productPreviewId=id;return renderProductPreview()}
  if(act==='start'){return setStatus(id,'preparando',Number(b.dataset.station))}
  if(act==='next-status')return setStatus(id,b.dataset.status);
  if(act==='cancel-order')return setStatus(id,'cancelado');
  if(act==='edit-order'){const o=(await api(`/orders/${id}`)).order;return newOrder(o)}
  if(act==='print'){document.body.classList.add('print-receipt');window.addEventListener('afterprint',()=>document.body.classList.remove('print-receipt'),{once:true});window.print();return;}
  if(act==='add-product')return productModal(null);
  if(act==='edit-product')return productModal(state.products.find(x=>x.id===id));
  if(act==='recipe')return recipeModal(id);
  if(act==='add-recipe-line'){const iid=Number($('#rIngredient')?.value),qty=Number($('#rQty')?.value);if(!iid||!Number.isFinite(qty)||qty<=0||Math.abs(qty*1000-Math.round(qty*1000))>1e-6)throw Error('Ingresa cantidad positiva con hasta 3 decimales');if(recipeDraft.some(x=>x.ingredient_id===iid))throw Error('El ingrediente ya está en esta receta');recipeDraft.push({ingredient_id:iid,qty_milli:Math.round(qty*1000)});$('#rQty').value='';return renderRecipeDraft()}
  if(act==='remove-recipe-line'){recipeDraft.splice(Number(b.dataset.index),1);return renderRecipeDraft()}
  if(act==='add-ingredient')return ingredientModal(null);
  if(act==='edit-ingredient')return ingredientModal(state.inventory.find(x=>x.id===id));
  if(act==='quick-movement'){
   const item=state.inventory.find(x=>x.id===id&&x.active);if(!item)throw Error('Ingrediente no disponible');
   const form=$('#movementForm'),type=b.dataset.type;
   if(!['entrada','merma'].includes(type))throw Error('Tipo de movimiento no válido');
   form.elements.ingredient_id.value=String(item.id);form.elements.type.value=type;
   form.elements.qty.value='';form.elements.note.value=type==='entrada'?'Reposición de inventario':'Merma registrada';
   form.scrollIntoView({behavior:'smooth',block:'center'});
   setTimeout(()=>form.elements.qty.focus({preventScroll:true}),180);
   notify(type==='entrada'?'Listo para reponer '+item.name:'Listo para registrar la merma de '+item.name);return;
  }
  if(act==='add-supplier')return supplierModal(null);
  if(act==='edit-supplier')return supplierModal(state.suppliers.find(x=>x.id===id));
  if(act==='load-movements')return loadMovements();
  if(act==='new-purchase')return newPurchase();
  if(act==='add-purchase-line'){
   const item=Number($('#pIngredient')?.value),qty=Number($('#pQty')?.value),price=Number($('#pPrice')?.value);
   if(!item||!Number.isFinite(qty)||qty<=0||!Number.isFinite(price)||price<0||Math.abs(qty*1000-Math.round(qty*1000))>1e-6)throw Error('Cantidad (hasta 3 decimales) y precio válidos requeridos');
   purchaseDraft.push({ingredient_id:item,qty_milli:Math.round(qty*1000),unit_price_cents:pesos(price)});$('#pQty').value='';$('#pPrice').value='';return renderPurchaseDraft();
  }
  if(act==='remove-purchase-line'){purchaseDraft.splice(Number(b.dataset.index),1);return renderPurchaseDraft()}
  if(act==='purchase-state'){
   const status=b.dataset.status;
   if(!confirm(status==='recibido'?'¿Se recibió físicamente toda la mercancía? Esta acción incrementa inventario y no puede revertirse.':status==='enviado'?'¿Marcar como enviada? No enviará correos ni mensajes automáticamente.':'¿Cancelar orden de compra?'))return;
   await api(`/purchases/${id}/status`,{method:'POST',body:{status}});await load();await loadPurchases();notify('Compra actualizada');return;
  }
  if(act==='consultar_reporte')return loadReport();
  if(act==='load-users')return loadUsers();
  if(act==='save-role'){const uid=b.dataset.uid;const role=document.querySelector('[data-role-id="'+uid+'"]')?.value;if(!role)throw Error('Rol no disponible');if(!confirm('¿Actualizar el rol de este empleado?'))return;await api('/staff',{method:'POST',body:{id:uid,role,active:true}});await loadUsers();notify('Rol actualizado');return;}
  if(act==='csv')return exportData('csv');
  if(act==='crear_respaldo')return exportData('json');
 }catch(e){notify(e.message,true)}
}
document.addEventListener('submit',submit);
document.addEventListener('click',click);
$('#orderSearch').addEventListener('input',renderOrders);$('#orderStatusFilter').addEventListener('change',renderOrders);$('#orderChannelFilter').addEventListener('change',renderOrders);
$('#inventorySearch').addEventListener('input',renderInventory);
$('#dailyForm').addEventListener('input',()=>{ $('#dailyForm').dataset.menuDirty='1';renderDailyPreview(); });
$('#dailyForm').addEventListener('change',()=>{ $('#dailyForm').dataset.menuDirty='1';renderDailyPreview(); });
$('#inventoryFilters').addEventListener('click',ev=>{
 const button=ev.target.closest('[data-inventory-filter]');if(!button)return;
 inventoryFilter=button.dataset.inventoryFilter;
 $$('#inventoryFilters [data-inventory-filter]').forEach(item=>{
  const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));
 });
 renderInventory();
});
window.addEventListener('online',()=>notify('Conexión recuperada'));window.addEventListener('offline',()=>notify('Sin conexión: no es posible guardar pedidos',true));
setInterval(()=>{if(state.user&&!$('#modal').open&&!$('#moreDialog').open&&!['menu','ajustes','inventario','compras','proveedores'].includes(page))load().catch(()=>notify('Sin conexión con el servidor',true))},45000);
setInterval(()=>$$('.k-elapsed[data-created-at]').forEach(el=>{el.textContent=elapsedSinceOrder(el.dataset.createdAt)}),60000);
if('serviceWorker' in navigator && (window.isSecureContext || location.hostname==='localhost'))navigator.serviceWorker.register('/service-worker.js').catch(()=>{});
init();
