-- Mesa Clara: actualizacion de nombres de funciones (conserva datos, privilegios y dependencias).
-- EJECUTAR DESPUES de 00_migrar_tablas_a_espanol.sql, y ANTES de 02_funciones.sql y 03_api.sql.
-- Es seguro si solo ejecutaste el primer script; los auxiliares posteriores pueden no existir.
-- No elimina tablas, usuarios ni registros. Requiere SQL Editor con permisos de propietario.
begin;
do $renombrar$ declare v record; anterior regprocedure; actual regprocedure; begin
 if to_regclass('public.personal') is null then raise exception 'Primero migra las tablas a espanol: falta public.personal'; end if;
 for v in select * from (values
  ('mc_on_auth_user()','crear_perfil_usuario()'),
  ('mc_role()','obtener_rol()'),
  ('mc_require(text[])','verificar_permiso(text[])'),
  ('mc_today()','fecha_local()'),
  ('mc_order_summary(bigint)','resumen_pedido(bigint)'),
  ('mc_order_detail(bigint)','detalle_pedido(bigint)'),
  ('mc_save_lines(bigint,jsonb)','guardar_detalle_pedido(bigint,jsonb)'),
  ('mc_apply_inventory(bigint,uuid)','aplicar_inventario_pedido(bigint,uuid)'),
  ('mc_api(text,jsonb)','api_restaurante(text,jsonb)')
 ) as t(vieja,nueva) loop
 anterior:=to_regprocedure('public.'||v.vieja);
 actual:=to_regprocedure('public.'||v.nueva);
 if anterior is not null and actual is not null then
   raise exception 'Conflicto: existen las dos funciones % y %',v.vieja,v.nueva;
 elsif anterior is not null then
   execute format('alter function public.%I rename to %I', split_part(v.vieja,'(',1),split_part(v.nueva,'(',1));
 end if;
 end loop; end $renombrar$;
-- Actualizar procedimientos mediante los archivos 02 y 03 nuevos inmediatamente despues.
notify pgrst,'reload schema';
commit;
