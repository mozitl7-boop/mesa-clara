-- Mesa Clara Nube | API RPC. Ejecutar DESPUÉS de 01 y 02.
create or replace function public.api_restaurante(p_action text,p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 role_name text; uid uuid; idv bigint; orderrow public.pedidos%rowtype;
 item jsonb; val jsonb; v jsonb; total bigint; paid bigint; refunded bigint;
 action text; next_status text; st integer; d date; start_day date; end_day date;
 qty bigint; delta bigint; stock_before bigint; ingredient public.ingredientes%rowtype;
 purchase public.compras%rowtype; purchases jsonb; r jsonb;
 channel_list jsonb; daily_list jsonb; tops jsonb; ordercount integer; active_total bigint;
 rowrec record; supplier_id bigint; i bigint; email text; message text;
begin
 uid:=auth.uid();
 role_name:=public.verificar_permiso();
 if p_data is null then p_data:='{}'::jsonb; end if;

 if p_action='sesion' then
  return jsonb_build_object('authenticated',true,'needs_setup',false,'csrf','',
    'user',(select jsonb_build_object('id',id,'username',email,'display_name',display_name,'role',role)
             from public.personal where id=uid));
 end if;

 if p_action='datos_iniciales' then
  d:=public.fecha_local();
  return jsonb_build_object(
   'user',(select jsonb_build_object('id',id,'username',email,'display_name',display_name,'role',role)
      from public.personal where id=uid),
   'settings',(select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) from public.configuracion),
   'today',d::text,
   'products',(select coalesce(jsonb_agg(to_jsonb(x) order by x.active desc,x.category,x.name),'[]'::jsonb) from public.productos x),
   'daily',(select to_jsonb(x) from public.menu_diario x where x.day=d),
   'orders',(select coalesce(jsonb_agg(public.resumen_pedido(x.id) order by x.id desc),'[]'::jsonb)
    from (select id from public.pedidos where status in ('pendiente','preparando','listo')
      or id in (select id from public.pedidos order by id desc limit 250)
      order by id desc limit 500) x),
   'inventory',(select coalesce(jsonb_agg(to_jsonb(x) order by x.active desc,x.name),'[]'::jsonb) from public.ingredientes x),
   'suppliers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.active desc,x.name),'[]'::jsonb) from public.proveedores x)
  );
 end if;

 if p_action='listar_pedidos_por_fecha' then
  d:=coalesce(nullif(p_data->>'day','')::date,public.fecha_local());
  if not isfinite(d) or d>public.fecha_local() then raise exception 'Fecha de pedidos inválida'; end if;
  return jsonb_build_object('orders',(
   select coalesce(jsonb_agg(public.resumen_pedido(id) order by created_at desc,id desc),'[]'::jsonb)
   from public.pedidos
   where created_at >= (d::timestamp at time zone 'America/Mexico_City')
     and created_at < ((d+1)::timestamp at time zone 'America/Mexico_City')
  ));
 end if;

 if p_action='consultar_pedido' then
  return jsonb_build_object('order',public.detalle_pedido((p_data->>'id')::bigint));
 end if;

 if p_action in ('crear_pedido','editar_pedido') then
  perform public.verificar_permiso(array['admin','operacion']);
  if p_data->>'channel' not in ('salon','telefono','whatsapp') or
     p_data->>'delivery' not in ('mesa','recoger','domicilio') then raise exception 'Canal o entrega inválidos'; end if;
  if p_data->>'delivery'='domicilio' and btrim(coalesce(p_data->>'address',''))='' then
    raise exception 'Se requiere una dirección para entrega a domicilio'; end if;
  if length(coalesce(p_data->>'customer',''))>100 or length(coalesce(p_data->>'contact',''))>100 or
     length(coalesce(p_data->>'address',''))>300 or length(coalesce(p_data->>'note',''))>500 then
    raise exception 'Datos del pedido demasiado largos'; end if;
  if p_action='crear_pedido' then
   insert into public.pedidos(code,channel,delivery,customer,contact,address,note,total_cents,created_by)
   values('TMP-'||gen_random_uuid()::text,p_data->>'channel',p_data->>'delivery',
     left(coalesce(p_data->>'customer',''),100),left(coalesce(p_data->>'contact',''),100),
     left(coalesce(p_data->>'address',''),300),left(coalesce(p_data->>'note',''),500),0,uid)
   returning id into idv;
   total:=public.guardar_detalle_pedido(idv,p_data->'items');
   update public.pedidos set total_cents=total::integer,
     code=to_char(public.fecha_local(),'YYMMDD')||'-'||lpad(idv::text,5,'0') where id=idv;
   insert into public.historial_pedidos(order_id,event,detail,user_id)
      values(idv,'Creado','Pedido registrado desde '||(p_data->>'channel'),uid);
  else
   idv:=(p_data->>'id')::bigint;
   select * into orderrow from public.pedidos where id=idv for update;
   if not found or orderrow.status<>'pendiente' then raise exception 'Solo pueden editarse pedidos pendientes'; end if;
   delete from public.detalle_pedidos where order_id=idv;
   total:=public.guardar_detalle_pedido(idv,p_data->'items');
   select coalesce(sum(amount_cents) filter(where kind='cobro'),0)-coalesce(sum(amount_cents) filter(where kind='reembolso'),0)
     into paid from public.movimientos_pago where order_id=idv;
   if paid>total then raise exception 'El total editado no puede ser menor que lo cobrado'; end if;
   update public.pedidos set channel=p_data->>'channel',delivery=p_data->>'delivery',
      customer=left(coalesce(p_data->>'customer',''),100),contact=left(coalesce(p_data->>'contact',''),100),
      address=left(coalesce(p_data->>'address',''),300),note=left(coalesce(p_data->>'note',''),500),
      total_cents=total::int,updated_at=now() where id=idv;
   insert into public.historial_pedidos(order_id,event,detail,user_id) values(idv,'Editado','Actualizó datos y platillos',uid);
  end if;
  return jsonb_build_object('order',public.detalle_pedido(idv));
 end if;

 if p_action='actualizar_estado_pedido' then
  perform public.verificar_permiso(array['admin','operacion','cocina']);
  idv:=(p_data->>'id')::bigint; next_status:=p_data->>'status';
  select * into orderrow from public.pedidos where id=idv for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if not ((orderrow.status='pendiente' and next_status in ('preparando','cancelado')) or
      (orderrow.status='preparando' and next_status in ('listo','cancelado')) or
      (orderrow.status='listo' and next_status in ('entregado','cancelado'))) then
     raise exception 'Cambio de estado no permitido'; end if;
  if next_status='preparando' then
    st:=coalesce(nullif(p_data->>'station','')::int,1);
    if st not in (1,2) then raise exception 'Estación de cocina inválida'; end if;
  end if;
  update public.pedidos set status=next_status,updated_at=now(),
    station=case when next_status='preparando' then st else station end,
    started_at=case when next_status='preparando' then now() else started_at end,
    ready_at=case when next_status='listo' then now() else ready_at end,
    delivered_at=case when next_status='entregado' then now() else delivered_at end,
    cancelled_at=case when next_status='cancelado' then now() else cancelled_at end
    where id=idv;
  if next_status='preparando' and not orderrow.inventory_applied then
    message:=public.aplicar_inventario_pedido(idv,uid);
    update public.pedidos set inventory_warning=message where id=idv;
  end if;
  insert into public.historial_pedidos(order_id,event,detail,user_id)
   values(idv,'Estado',orderrow.status||' → '||next_status||case when st is not null then ' · Estufa '||st else '' end,uid);
  return jsonb_build_object('order',public.detalle_pedido(idv));
 end if;

 if p_action in ('registrar_pago','registrar_reembolso') then
  if p_action='registrar_reembolso' then perform public.verificar_permiso(array['admin']);
  else perform public.verificar_permiso(array['admin','operacion']); end if;
  idv:=(p_data->>'id')::bigint;
  select * into orderrow from public.pedidos where id=idv for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if p_data->>'method' not in ('efectivo','tarjeta','transferencia') then raise exception 'Medio de pago inválido'; end if;
  total:=(p_data->>'amount_cents')::bigint;
  if total<1 or total>200000000 then raise exception 'Monto de pago inválido'; end if;
  select coalesce(sum(amount_cents) filter(where kind='cobro'),0),coalesce(sum(amount_cents) filter(where kind='reembolso'),0)
   into paid,refunded from public.movimientos_pago where order_id=idv;
  if p_action='registrar_pago' then
   if orderrow.status='cancelado' or total>orderrow.total_cents-paid+refunded then
    raise exception 'Pago mayor al saldo o pedido cancelado'; end if;
  elsif total>paid-refunded then raise exception 'Reembolso superior a lo cobrado'; end if;
  insert into public.movimientos_pago(order_id,kind,method,amount_cents,reference,created_by)
   values(idv,case when p_action='registrar_pago' then 'cobro' else 'reembolso' end,
    p_data->>'method',total::int,left(coalesce(p_data->>'reference',''),150),uid);
  insert into public.historial_pedidos(order_id,event,detail,user_id)
    values(idv,case when p_action='registrar_pago' then 'Pago' else 'Reembolso' end,
         (p_data->>'method')||' · '||total::text||' centavos (confirmación manual)',uid);
  return jsonb_build_object('order',public.detalle_pedido(idv));
 end if;

 if p_action='guardar_producto' then
  perform public.verificar_permiso(array['admin','operacion','cocina']);
  if p_data->>'category' not in ('carta','guisado','bebidas','postres','extras') then raise exception 'Categoría inválida'; end if;
  if btrim(coalesce(p_data->>'name',''))='' then raise exception 'Se requiere nombre del producto'; end if;
  if nullif(p_data->>'id','') is not null then
   update public.productos set name=left(btrim(p_data->>'name'),120),category=p_data->>'category',
     price_cents=(p_data->>'price_cents')::int,notes=left(coalesce(p_data->>'notes',''),350),
     active=coalesce((p_data->>'active')::boolean,true),availability=coalesce((p_data->>'availability')::boolean,true)
   where id=(p_data->>'id')::bigint returning id into idv;
  else
   insert into public.productos(name,category,price_cents,notes,active,availability)
    values(left(btrim(p_data->>'name'),120),p_data->>'category',(p_data->>'price_cents')::int,
      left(coalesce(p_data->>'notes',''),350),coalesce((p_data->>'active')::boolean,true),
      coalesce((p_data->>'availability')::boolean,true)) returning id into idv;
  end if;
  if idv is null then raise exception 'Producto inexistente'; end if;
  return jsonb_build_object('ok',true,'id',idv);
 end if;

 if p_action='guardar_menu_diario' then
  perform public.verificar_permiso(array['admin','operacion','cocina']);
  d:=public.fecha_local();
  if (p_data->>'price_cents')::int<0 then raise exception 'Precio inválido'; end if;
  if (p_data->>'option_a')::bigint=(p_data->>'option_b')::bigint then raise exception 'Selecciona dos guisados diferentes'; end if;
  if not exists(select 1 from public.productos where id=(p_data->>'option_a')::bigint and category='guisado' and active) or
     not exists(select 1 from public.productos where id=(p_data->>'option_b')::bigint and category='guisado' and active) then
     raise exception 'Registra dos guisados activos en catálogo'; end if;
  if coalesce((p_data->>'published')::boolean,false) and (p_data->>'price_cents')::int<1 then
     raise exception 'Confirma precio antes de publicar'; end if;
  insert into public.menu_diario(day,price_cents,soup,drink,dessert,option_a,option_b,available_a,available_b,published,updated_at)
   values(d,(p_data->>'price_cents')::int,left(coalesce(p_data->>'soup',''),120),
     left(coalesce(p_data->>'drink',''),120),left(coalesce(p_data->>'dessert',''),120),
     (p_data->>'option_a')::bigint,(p_data->>'option_b')::bigint,
     coalesce((p_data->>'available_a')::boolean,true),coalesce((p_data->>'available_b')::boolean,true),
     coalesce((p_data->>'published')::boolean,false),now())
  on conflict(day) do update set price_cents=excluded.price_cents,soup=excluded.soup,drink=excluded.drink,
     dessert=excluded.dessert,option_a=excluded.option_a,option_b=excluded.option_b,
     available_a=excluded.available_a,available_b=excluded.available_b,published=excluded.published,updated_at=now();
  return jsonb_build_object('ok',true);
 end if;

 if p_action='guardar_ingrediente' then
  perform public.verificar_permiso(array['admin']);
  if nullif(p_data->>'id','') is not null then
   update public.ingredientes set name=left(btrim(p_data->>'name'),120),
    min_milli=round((p_data->>'minimum')::numeric*1000)::bigint
   where id=(p_data->>'id')::bigint returning id into idv;
  else
   qty:=round(coalesce(nullif(p_data->>'stock',''),'0')::numeric*1000)::bigint;
   if qty<0 then raise exception 'Existencia inicial inválida'; end if;
   insert into public.ingredientes(name,unit,stock_milli,min_milli)
    values(left(btrim(p_data->>'name'),120),p_data->>'unit',qty,
      round((p_data->>'minimum')::numeric*1000)::bigint) returning id into idv;
   if qty>0 then insert into public.movimientos_inventario(ingredient_id,delta_milli,reason,reference,created_by)
     values(idv,qty,'inicial','Alta de ingrediente',uid); end if;
  end if;
  if idv is null then raise exception 'Ingrediente inexistente'; end if;
  return jsonb_build_object('ok',true,'id',idv);
 end if;

 if p_action='registrar_movimiento_inventario' then
  perform public.verificar_permiso(array['admin']);
  idv:=(p_data->>'ingredient_id')::bigint;
  select * into ingredient from public.ingredientes where id=idv for update;
  if not found then raise exception 'Ingrediente inexistente'; end if;
  qty:=round((p_data->>'qty')::numeric*1000)::bigint;
  if qty<0 or qty>1000000000 then raise exception 'Cantidad fuera de rango'; end if;
  action:=p_data->>'type';
  if action not in ('entrada','salida','merma','ajuste') then raise exception 'Movimiento desconocido'; end if;
  if btrim(coalesce(p_data->>'note',''))='' then raise exception 'Describe el motivo del movimiento'; end if;
  if action='ajuste' then delta:=qty-ingredient.stock_milli;
  elsif action='entrada' then delta:=qty;
  else delta:=-qty; end if;
  if ingredient.stock_milli+delta<0 then raise exception 'Existencia insuficiente'; end if;
  update public.ingredientes set stock_milli=stock_milli+delta where id=idv;
  insert into public.movimientos_inventario(ingredient_id,delta_milli,reason,reference,created_by)
     values(idv,delta,action,left(p_data->>'note',200),uid);
  return jsonb_build_object('ok',true,'delta_milli',delta);
 end if;

 if p_action='guardar_proveedor' then
  perform public.verificar_permiso(array['admin']);
  if btrim(coalesce(p_data->>'name',''))='' then raise exception 'El proveedor necesita nombre'; end if;
  if nullif(p_data->>'id','') is not null then
   update public.proveedores set name=left(btrim(p_data->>'name'),120),
    contact=left(coalesce(p_data->>'contact',''),120),phone=left(coalesce(p_data->>'phone',''),65),
    email=left(coalesce(p_data->>'email',''),140),lead_days=coalesce(nullif(p_data->>'lead_days','')::int,0),
    terms=left(coalesce(p_data->>'terms',''),240),notes=left(coalesce(p_data->>'notes',''),500)
    where id=(p_data->>'id')::bigint returning id into idv;
  else
   insert into public.proveedores(name,contact,phone,email,lead_days,terms,notes)
    values(left(btrim(p_data->>'name'),120),left(coalesce(p_data->>'contact',''),120),
     left(coalesce(p_data->>'phone',''),65),left(coalesce(p_data->>'email',''),140),
     coalesce(nullif(p_data->>'lead_days','')::int,0),left(coalesce(p_data->>'terms',''),240),
     left(coalesce(p_data->>'notes',''),500)) returning id into idv;
  end if;
  if idv is null then raise exception 'Proveedor inexistente'; end if;
  return jsonb_build_object('ok',true,'id',idv);
 end if;

 if p_action='crear_compra' then
  perform public.verificar_permiso(array['admin']);
  if jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 70 then
     raise exception 'Agrega ingredientes a la orden'; end if;
  supplier_id:=(p_data->>'supplier_id')::bigint;
  if not exists(select 1 from public.proveedores where id=supplier_id and active) then
   raise exception 'Proveedor no disponible'; end if;
  insert into public.compras(supplier_id,notes,created_by)
    values(supplier_id,left(coalesce(p_data->>'notes',''),350),uid) returning id into idv;
  for item in select value from jsonb_array_elements(p_data->'lines') loop
   qty:=round((item->>'qty')::numeric*1000)::bigint;
   total:=(item->>'unit_price_cents')::bigint;
   if qty<1 or total<0 or total>200000000 then raise exception 'Cantidad o costo inválido'; end if;
   if not exists(select 1 from public.ingredientes where id=(item->>'ingredient_id')::bigint and active) then
    raise exception 'Ingrediente no disponible'; end if;
   insert into public.detalle_compras(purchase_id,ingredient_id,qty_milli,unit_price_cents)
    values(idv,(item->>'ingredient_id')::bigint,qty,total::int);
  end loop;
  return jsonb_build_object('ok',true,'id',idv);
 end if;

 if p_action='actualizar_estado_compra' then
  perform public.verificar_permiso(array['admin']);
  idv:=(p_data->>'id')::bigint; next_status:=p_data->>'status';
  select * into purchase from public.compras where id=idv for update;
  if not found then raise exception 'Orden de compra inexistente'; end if;
  if not ((purchase.status='borrador' and next_status in ('enviado','cancelado')) or
      (purchase.status='enviado' and next_status in ('recibido','cancelado'))) then
   raise exception 'Estado inválido o compra ya recibida'; end if;
  if next_status='recibido' then
   -- Serialización por ingrediente, recepción exactamente una vez.
   for rowrec in select distinct ingredient_id as id from public.detalle_compras
     where purchase_id=idv order by ingredient_id loop
     perform 1 from public.ingredientes where id=rowrec.id for update;
   end loop;
   for rowrec in select ingredient_id,sum(qty_milli)::bigint as qty
    from public.detalle_compras where purchase_id=idv group by ingredient_id loop
    update public.ingredientes set stock_milli=stock_milli+rowrec.qty where id=rowrec.ingredient_id;
    insert into public.movimientos_inventario(ingredient_id,delta_milli,reason,reference,created_by)
    values(rowrec.ingredient_id,rowrec.qty,'compra','OC-'||idv,uid);
   end loop;
  end if;
  update public.compras set status=next_status,
   ordered_at=case when next_status='enviado' then now() else ordered_at end,
   received_at=case when next_status='recibido' then now() else received_at end
   where id=idv;
  return jsonb_build_object('ok',true);
 end if;

 if p_action='consultar_receta' then
  perform public.verificar_permiso(array['admin']);
  return jsonb_build_object('recipe',coalesce((select jsonb_agg(to_jsonb(x)) from public.recetas x
   where x.product_id=(p_data->>'id')::bigint),'[]'::jsonb));
 end if;
 if p_action='guardar_receta' then
  perform public.verificar_permiso(array['admin']);
  idv:=(p_data->>'id')::bigint;
  if not exists(select 1 from public.productos where id=idv) then raise exception 'Producto inexistente'; end if;
  if jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines')>50 then
   raise exception 'Receta inválida'; end if;
  delete from public.recetas where product_id=idv;
  for item in select value from jsonb_array_elements(p_data->'lines') loop
    qty:=round((item->>'qty')::numeric*1000)::bigint;
    if qty<1 then raise exception 'Cantidad inválida'; end if;
    insert into public.recetas(product_id,ingredient_id,qty_milli)
      values(idv,(item->>'ingredient_id')::bigint,qty);
  end loop;
  return jsonb_build_object('ok',true);
 end if;

 if p_action='listar_movimientos_inventario' then
  perform public.verificar_permiso(array['admin']);
  return jsonb_build_object('movements',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc)
   from (select s.*,i.name,i.unit from public.movimientos_inventario s join public.ingredientes i on i.id=s.ingredient_id
    order by s.id desc limit 100) x),'[]'::jsonb));
 end if;
 if p_action='listar_compras' then
  perform public.verificar_permiso(array['admin']);
  return jsonb_build_object('purchases',coalesce((select jsonb_agg(
      to_jsonb(p)||jsonb_build_object('supplier_name',s.name,'total_cents',(
        select coalesce(sum(round(pl.qty_milli*pl.unit_price_cents::numeric/1000)),0)::bigint from public.detalle_compras pl where pl.purchase_id=p.id),
        'lines',coalesce((select jsonb_agg(to_jsonb(x)) from (select pl.*,i.name,i.unit
          from public.detalle_compras pl join public.ingredientes i on i.id=pl.ingredient_id
           where pl.purchase_id=p.id order by pl.id) x),'[]'::jsonb)) order by p.id desc)
      from public.compras p join public.proveedores s on s.id=p.supplier_id),'[]'::jsonb));
 end if;

 if p_action='consultar_reporte' then
  perform public.verificar_permiso(array['admin','operacion']);
  start_day:=coalesce(nullif(p_data->>'from','')::date,public.fecha_local());
  end_day:=coalesce(nullif(p_data->>'to','')::date,public.fecha_local());
  if start_day>end_day or end_day-start_day>365 then raise exception 'Selecciona un periodo máximo de 365 días'; end if;
  select count(*)::int,coalesce(sum(total_cents) filter(where status<>'cancelado'),0)::bigint,
     count(*) filter(where status='entregado')::int,count(*) filter(where status='cancelado')::int
     into ordercount,active_total,st,i
     from public.pedidos where (created_at at time zone 'America/Mexico_City')::date between start_day and end_day;
  select coalesce(jsonb_object_agg(channel,n),'{}'::jsonb) into channel_list
    from (select channel,count(*)::int as n from public.pedidos
    where (created_at at time zone 'America/Mexico_City')::date between start_day and end_day group by channel) x;
  select coalesce(jsonb_object_agg(calendar.day::date::text,jsonb_build_object(
      'orders',coalesce(o.order_count,0),
      'amount_cents',coalesce(o.sales_cents,0),
      'expenses_cents',coalesce(p.expenses_cents,0))),'{}'::jsonb) into daily_list
   from generate_series(start_day::timestamp,end_day::timestamp,interval '1 day') as calendar(day)
   left join (
    select (created_at at time zone 'America/Mexico_City')::date as day,
      count(*)::int as order_count,
      coalesce(sum(total_cents) filter(where status<>'cancelado'),0)::bigint as sales_cents
    from public.pedidos
    where (created_at at time zone 'America/Mexico_City')::date between start_day and end_day
    group by 1
   ) o on o.day=calendar.day::date
   left join (
    select (purchase_order.received_at at time zone 'America/Mexico_City')::date as day,
      coalesce(sum(round(line.qty_milli*line.unit_price_cents::numeric/1000)),0)::bigint as expenses_cents
    from public.compras purchase_order
    join public.detalle_compras line on line.purchase_id=purchase_order.id
    where purchase_order.status='recibido'
      and (purchase_order.received_at at time zone 'America/Mexico_City')::date between start_day and end_day
    group by 1
   ) p on p.day=calendar.day::date;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.qty desc),'[]'::jsonb) into tops from
    (select l.label,sum(l.qty)::bigint as qty from public.detalle_pedidos l
       join public.pedidos o on o.id=l.order_id
     where o.status<>'cancelado' and (o.created_at at time zone 'America/Mexico_City')::date between start_day and end_day
     group by l.label order by qty desc limit 12) x;
  select coalesce(sum(case when m.kind='cobro' then m.amount_cents else -m.amount_cents end),0)::bigint
    into paid from public.movimientos_pago m join public.pedidos o on o.id=m.order_id
    where (o.created_at at time zone 'America/Mexico_City')::date between start_day and end_day;
  select coalesce(sum(greatest(0,o.total_cents-coalesce(z.net,0))) filter(where o.status<>'cancelado'),0)::bigint,
         coalesce(sum(greatest(0,coalesce(z.net,0))) filter(where o.status='cancelado'),0)::bigint
    into total,refunded
    from public.pedidos o left join lateral
       (select sum(case when m.kind='cobro' then m.amount_cents else -m.amount_cents end) as net
        from public.movimientos_pago m where m.order_id=o.id) z on true
    where (o.created_at at time zone 'America/Mexico_City')::date between start_day and end_day;
  return jsonb_build_object('from',start_day::text,'to',end_day::text,'orders',ordercount,
    'amount_cents',active_total,'collected_cents',paid,'receivable_cents',total,
    'refund_pending_cents',refunded,'delivered',st,'cancelled',i,
    'channels',jsonb_build_object('salon',coalesce((channel_list->>'salon')::int,0),
      'telefono',coalesce((channel_list->>'telefono')::int,0),'whatsapp',coalesce((channel_list->>'whatsapp')::int,0)),
    'daily',daily_list,'top_products',tops);
 end if;

 if p_action='guardar_configuracion' then
  perform public.verificar_permiso(array['admin']);
  if btrim(coalesce(p_data->>'restaurant_name',''))='' then raise exception 'Indica nombre comercial'; end if;
  update public.configuracion set value=left(btrim(p_data->>'restaurant_name'),100) where key='restaurant_name';
  update public.configuracion set value=case when coalesce((p_data->>'inventory_auto')::boolean,false) then '1' else '0' end
  where key='inventory_auto';
  return jsonb_build_object('ok',true);
 end if;

 if p_action='listar_personal' then
  perform public.verificar_permiso(array['admin']);
  return jsonb_build_object('users',coalesce((select jsonb_agg(
   jsonb_build_object('id',id,'username',email,'display_name',display_name,'role',role,
    'active',active,'created_at',created_at) order by created_at)
   from public.personal),'[]'::jsonb));
 end if;
 if p_action='actualizar_personal' then
  perform public.verificar_permiso(array['admin']);
  if p_data->>'role' not in ('admin','operacion','cocina','consulta') then raise exception 'Rol no válido'; end if;
  if (p_data->>'id')::uuid=uid then raise exception 'No puedes cambiar tu propio rol desde esta pantalla'; end if;
  update public.personal set role=p_data->>'role',active=coalesce((p_data->>'active')::boolean,true)
    where id=(p_data->>'id')::uuid;
  if not found then raise exception 'Empleado no encontrado'; end if;
  return jsonb_build_object('ok',true);
 end if;

 if p_action='crear_respaldo' then
  perform public.verificar_permiso(array['admin']);
  return jsonb_build_object('exported_at',now(), 'warning','Contiene datos privados; conservar cifrado',
    'settings',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.configuracion x),
    'products',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.productos x),
    'daily',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.menu_diario x),
    'orders',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.pedidos x),
    'order_lines',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.detalle_pedidos x),
    'money',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.movimientos_pago x),
    'events',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.historial_pedidos x),
    'ingredients',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.ingredientes x),
    'stock',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.movimientos_inventario x),
    'suppliers',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.proveedores x),
    'purchases',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.compras x),
    'purchase_lines',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.detalle_compras x),
    'recipes',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.recetas x));
 end if;

 raise exception 'Operación no admitida: %',p_action;
end $$;
revoke all on function public.api_restaurante(text,jsonb) from public,anon;
grant execute on function public.api_restaurante(text,jsonb) to authenticated;
-- Funciones auxiliares internas: no se exponen desde navegadores ni a visitantes.
revoke all on function public.obtener_rol() from public,anon;
revoke all on function public.verificar_permiso(text[]) from public,anon;
revoke all on function public.fecha_local() from public,anon;
-- Obligatorio: las policies RLS invocan obtener_rol() al leer tablas.
grant execute on function public.obtener_rol() to authenticated;
