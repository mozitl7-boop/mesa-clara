-- Mesa Clara Nube | Operaciones seguras y atómicas. Ejecutar DESPUÉS de 01_esquema.sql.
begin;

create or replace function public.resumen_pedido(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.pedidos%rowtype; pa bigint; re bigint; sm text; nt text;
begin
 select * into o from public.pedidos where id=p_id;
 if not found then return null; end if;
 select coalesce(sum(amount_cents) filter(where kind='cobro'),0),
        coalesce(sum(amount_cents) filter(where kind='reembolso'),0)
 into pa,re from public.movimientos_pago where order_id=p_id;
 select string_agg(qty::text||'× '||label,' • ' order by id),
 string_agg(case when btrim(note)<>'' then qty::text||'× '||label||': '||note else null end,' • ' order by id)
 into sm,nt from public.detalle_pedidos where order_id=p_id;
 return to_jsonb(o)||jsonb_build_object(
  'created_at',to_char(o.created_at at time zone 'America/Mexico_City','YYYY-MM-DD"T"HH24:MI:SS'),
  'updated_at',to_char(o.updated_at at time zone 'America/Mexico_City','YYYY-MM-DD"T"HH24:MI:SS'),
  'net_paid_cents',pa-re,'summary',coalesce(sm,''),'line_notes',coalesce(nt,''));
end $$;

create or replace function public.detalle_pedido(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare base jsonb; pa bigint; re bigint; st text; tot integer;
begin
 base:=public.resumen_pedido(p_id);
 if base is null then raise exception 'Pedido inexistente'; end if;
 select coalesce(sum(amount_cents) filter(where kind='cobro'),0),
        coalesce(sum(amount_cents) filter(where kind='reembolso'),0)
 into pa,re from public.movimientos_pago where order_id=p_id;
 st:=base->>'status';tot:=(base->>'total_cents')::integer;
 return base||jsonb_build_object(
   'operator',(select display_name from public.personal where id=(base->>'created_by')::uuid),
   'lines',coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.detalle_pedidos x where x.order_id=p_id),'[]'::jsonb),
   'payments',coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.movimientos_pago x where x.order_id=p_id and kind='cobro'),'[]'::jsonb),
   'refunds',coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.movimientos_pago x where x.order_id=p_id and kind='reembolso'),'[]'::jsonb),
   'events',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('display_name',s.display_name,'created_at',to_char(x.created_at at time zone 'America/Mexico_City','YYYY-MM-DD"T"HH24:MI:SS')) order by x.id)
     from public.historial_pedidos x left join public.personal s on s.id=x.user_id where x.order_id=p_id),'[]'::jsonb),
   'paid_cents',pa,'refunded_cents',re,'net_paid_cents',pa-re,
   'due_cents',case when st='cancelado' then 0 else greatest(0,tot-pa+re) end,
   'refund_pending_cents',case when st='cancelado' then greatest(0,pa-re) else 0 end);
end $$;

-- Valida catálogo y precio EN LA BASE, no el importe que mande el iPhone.
create or replace function public.guardar_detalle_pedido(p_id bigint,p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare item jsonb; prod public.productos%rowtype; daily public.menu_diario%rowtype;
 n int; g bigint; label text; price int; itemnote text; total bigint:=0; valid_count int:=0;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 45 then
  raise exception 'Agrega entre 1 y 45 platillos'; end if;
 select * into daily from public.menu_diario where day=public.fecha_local();
 for item in select value from jsonb_array_elements(p_items) loop
  valid_count:=valid_count+1;
  n:=coalesce((item->>'qty')::int,0);
  if n<1 or n>99 then raise exception 'Cantidad inválida'; end if;
  itemnote:=left(coalesce(item->>'note',''),280);
  if item->>'kind'='daily' then
    g:=(item->>'guisado_id')::bigint;
    if daily.day is null or not daily.published or daily.price_cents<1 then raise exception 'El menú diario no está publicado'; end if;
    if not ((daily.option_a=g and daily.available_a) or (daily.option_b=g and daily.available_b)) then
       raise exception 'Guisado agotado o no disponible'; end if;
    select * into prod from public.productos where id=g and active=true;
    if not found then raise exception 'Guisado no disponible'; end if;
    price:=daily.price_cents;label:='Comida corrida — '||prod.name;
    itemnote:=concat_ws(' | ',nullif(itemnote,''),nullif(concat_ws('; ',nullif('Sopa: '||daily.soup,'Sopa: '),
              nullif('Agua: '||daily.drink,'Agua: '),nullif('Postre: '||daily.dessert,'Postre: ')),''));
    insert into public.detalle_pedidos(order_id,product_id,guisado_id,label,qty,price_cents,note)
       values(p_id,null,g,label,n,price,itemnote);
  else
    select * into prod from public.productos where id=(item->>'product_id')::bigint and active=true and availability=true;
    if not found or prod.price_cents<1 then raise exception 'Producto agotado o sin precio confirmado'; end if;
    price:=prod.price_cents;label:=prod.name;
    insert into public.detalle_pedidos(order_id,product_id,guisado_id,label,qty,price_cents,note)
       values(p_id,prod.id,null,label,n,price,itemnote);
  end if;
  total:=total+price*n;
  if total>200000000 then raise exception 'Importe fuera de rango'; end if;
 end loop;
 return total::integer;
end $$;

-- Descuento por receta sólo si no es menú variable, TODAS las líneas tienen receta y hay stock suficiente.
-- No genera existencias negativas y jamás consume un mismo pedido dos veces.
create or replace function public.aplicar_inventario_pedido(p_id bigint,p_uid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare rec record; line record; missing text; shortages text;
begin
 if (select value from public.configuracion where key='inventory_auto')<>'1' then
  return 'Descuento automático desactivado hasta validar recetas'; end if;
 if exists(select 1 from public.detalle_pedidos where order_id=p_id and guisado_id is not null) then
  return 'Comida corrida: registrar insumos manualmente hasta validar todas sus recetas diarias'; end if;
 for line in select * from public.detalle_pedidos where order_id=p_id loop
  if not exists(select 1 from public.recetas where product_id=line.product_id) then
   return 'Sin receta completa para '||line.label||'. No se descontó inventario.';
  end if;
 end loop;
 -- Bloqueo ordenado de los insumos involucrados para evitar carreras entre pedidos simultáneos.
 for rec in select i.id from public.ingredientes i where i.id in (
    select r.ingredient_id from public.recetas r join public.detalle_pedidos l on l.product_id=r.product_id where l.order_id=p_id
   ) order by i.id for update loop
  null;
 end loop;
 select string_agg(i.name,', ') into shortages
 from (select r.ingredient_id,sum(r.qty_milli*l.qty)::bigint as qty
   from public.detalle_pedidos l join public.recetas r on r.product_id=l.product_id
   where l.order_id=p_id group by r.ingredient_id) sums
 join public.ingredientes i on i.id=sums.ingredient_id
 where not i.active or i.stock_milli<sums.qty;
 if shortages is not null then return 'Inventario insuficiente: '||shortages||'. Ajustar manualmente.'; end if;
 for rec in select r.ingredient_id,sum(r.qty_milli*l.qty)::bigint as qty
   from public.detalle_pedidos l join public.recetas r on r.product_id=l.product_id
   where l.order_id=p_id group by r.ingredient_id loop
  update public.ingredientes set stock_milli=stock_milli-rec.qty where id=rec.ingredient_id;
  insert into public.movimientos_inventario(ingredient_id,delta_milli,reason,reference,created_by)
  values(rec.ingredient_id,-rec.qty,'receta','Pedido '||p_id,p_uid);
 end loop;
 update public.pedidos set inventory_applied=true where id=p_id;
 return '';
end $$;

-- A los navegadores sólo se les permite llamar la API controlada, no los auxiliares.
revoke all on function public.resumen_pedido(bigint) from public, anon, authenticated;
revoke all on function public.detalle_pedido(bigint) from public, anon, authenticated;
revoke all on function public.guardar_detalle_pedido(bigint,jsonb) from public, anon, authenticated;
revoke all on function public.aplicar_inventario_pedido(bigint,uuid) from public, anon, authenticated;
commit;
