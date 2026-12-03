-- Mesa Clara: migracion SEGURA de los nombres de tablas.
-- Usar si el primer script antiguo (mc_*) YA fue ejecutado.
-- Preserva datos, claves primarias, foraneas, indices, RLS y tablas de auth.
-- Una unica transaccion. Ejecutar ANTES de los scripts 02 y 03 nuevos.
begin;
do $migracion$
declare v record; vieja regclass; nueva regclass;
begin
  for v in select * from (values
    ('mc_staff','personal'),
    ('mc_settings','configuracion'),
    ('mc_products','productos'),
    ('mc_daily','menu_diario'),
    ('mc_orders','pedidos'),
    ('mc_order_lines','detalle_pedidos'),
    ('mc_money','movimientos_pago'),
    ('mc_events','historial_pedidos'),
    ('mc_ingredients','ingredientes'),
    ('mc_stock','movimientos_inventario'),
    ('mc_suppliers','proveedores'),
    ('mc_purchases','compras'),
    ('mc_purchase_lines','detalle_compras'),
    ('mc_recipes','recetas')
  ) as r(anterior,actual) loop
    vieja:=to_regclass(format('public.%I',v.anterior));
    nueva:=to_regclass(format('public.%I',v.actual));
    if vieja is not null and nueva is not null then
      raise exception 'Conflicto: existen public.% y public.%. No se cambiaron tablas.',v.anterior,v.actual;
    elsif vieja is null and nueva is null then
      raise exception 'No existe ni public.% ni public.%. Verifica que el primer script original se completo.',v.anterior,v.actual;
    elsif vieja is not null then
      execute format('alter table public.%I rename to %I',v.anterior,v.actual);
    end if;
  end loop;
end;
$migracion$;

-- La funcion de alta de personal del script 01 original utiliza el nombre antiguo;
-- se actualiza sin eliminar el trigger que ya esta asociado a ella.
create or replace function public.mc_on_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.personal(id,email,display_name,role,active)
 values(new.id,coalesce(new.email,''),coalesce(nullif(new.raw_user_meta_data->>'display_name',''),split_part(new.email,'@',1)),'consulta',true)
 on conflict(id) do nothing;
 return new;
end $$;
create or replace function public.mc_role() returns text
language sql stable security definer set search_path = '' as $$
 select role from public.personal where id=(select auth.uid()) and active=true limit 1
$$;
notify pgrst, 'reload schema';
commit;
