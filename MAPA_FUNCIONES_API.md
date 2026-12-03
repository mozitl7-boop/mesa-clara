# Funciones y acciones de Mesa Clara en español

## Funciones SQL

| Antes | Ahora |
|---|---|
| `mc_on_auth_user` | `crear_perfil_usuario` |
| `mc_role` | `obtener_rol` |
| `mc_require` | `verificar_permiso` |
| `mc_today` | `fecha_local` |
| `mc_order_summary` | `resumen_pedido` |
| `mc_order_detail` | `detalle_pedido` |
| `mc_save_lines` | `guardar_detalle_pedido` |
| `mc_apply_inventory` | `aplicar_inventario_pedido` |
| `mc_api` | `api_restaurante` |

## Acciones de API (`api_restaurante`)

| Antes | Ahora |
|---|---|
| `session` | `sesion` |
| `bootstrap` | `datos_iniciales` |
| `get_order` | `consultar_pedido` |
| `create_order` | `crear_pedido` |
| `edit_order` | `editar_pedido` |
| `order_status` | `actualizar_estado_pedido` |
| `payment` | `registrar_pago` |
| `refund` | `registrar_reembolso` |
| `product_save` | `guardar_producto` |
| `daily_save` | `guardar_menu_diario` |
| `ingredient_save` | `guardar_ingrediente` |
| `movement_save` | `registrar_movimiento_inventario` |
| `supplier_save` | `guardar_proveedor` |
| `purchase_create` | `crear_compra` |
| `purchase_status` | `actualizar_estado_compra` |
| `recipe_get` | `consultar_receta` |
| `recipe_save` | `guardar_receta` |
| `movement_list` | `listar_movimientos_inventario` |
| `purchase_list` | `listar_compras` |
| `report` | `consultar_reporte` |
| `settings_save` | `guardar_configuracion` |
| `users_list` | `listar_personal` |
| `staff_update` | `actualizar_personal` |
| `backup` | `crear_respaldo` |

Se conservan `p_action` y `p_data` como nombres internos de los parámetros SQL, y las claves JSON ya utilizadas por la interfaz. Renombrar los parámetros de una función existente no es compatible con `CREATE OR REPLACE FUNCTION` sin recrearla, por lo que esto evita eliminar funciones y sus dependencias.

Ejemplo de petición desde JavaScript:

```js
const { data, error } = await supabase.rpc('api_restaurante', {
  p_action: 'consultar_pedido',
  p_data: { id: 1 }
});
```

Los identificadores internos del SDK de Supabase (`auth`, `postgres_changes`) tampoco se traducen: son nombres definidos por el proveedor.
