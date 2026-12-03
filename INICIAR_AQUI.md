# Mesa Clara Nube — aplicación web para restaurante

## Arquitectura

```text
Safari en iPhone / Navegador en PC (HTTPS)
         │
         ▼
Cloudflare Pages (recomendado) / Vercel (demo académica)
         │  Web estática: site/index.html + app.js + style.css
         ▼
Supabase Auth -> verificación de usuario
         │
Supabase PostgreSQL -> RPC api_restaurante (transacciones seguras)
         │
Supabase Realtime -> avisa cuando cambian pedidos, menú o existencias
```

Ninguna clave administrativa se envía a los navegadores. `site/config.js` solo contiene la URL y la *publishable/anon key*, valores públicos utilizados con políticas RLS activadas. **No colocar jamás `service_role`, `secret` ni contraseñas de la base en el frontend.**

## 1. Crear proyecto de Supabase

1. Crea una cuenta y un proyecto en https://supabase.com/dashboard.
2. Elige una contraseña fuerte para el proyecto y una región apropiada para México.
3. Abre **SQL Editor**. Ejecuta **en este orden y cada uno completo**:
   1. `supabase/01_esquema.sql` (tablas en español, usuarios, permisos, RLS y Realtime).
   2. `supabase/02_funciones.sql` (cálculos de pedidos, detalle y descuento opcional por receta).
   3. `supabase/03_api.sql` (API `api_restaurante` y operaciones en español, transacciones atómicas).
4. Si cualquiera devuelve un error, **no continúes**: guarda la captura y revisa la instrucción antes de repetirla.
   Si el proyecto ya existe y solo actualizas la respuesta de reportes, vuelve a ejecutar completo `supabase/03_api.sql`; no es necesario recrear tablas.
5. En **Authentication → Providers → Email**, desactiva la posibilidad de **registro público de usuarios**. Solo personal dado de alta por un administrador.
6. En **Authentication → Users**, crea al primer empleado con un **correo electrónico real** y una contraseña segura; confirma el correo según la opción de Supabase.
7. En SQL Editor, promueve **únicamente tu usuario** a administrador (cambia el correo):

   ```sql
   update public.personal
   set role='admin', display_name='admin'
   where email='ismonzi15@gmail.com';
   ```

   Comprueba que actualizó **1 fila**:

   ```sql
   select email,display_name,role,active from public.personal;
   ```

   No se habilita ninguna cuenta admin por defecto, ni hay contraseñas de muestra.

## 2. Configurar el sitio

1. Ve a **Project Settings → API** o **API Keys** en Supabase.
2. Copia **Project URL** y **Publishable key** (o `anon` pública).
3. Abre `site/config.js` con cualquier editor y reemplaza los dos marcadores:

   ```js
   window.MC_CONFIG = {
     url: 'https://id-real.supabase.co',
     publishableKey: 'sb_publishable_...'
   };
   ```

4. **No uses `service_role` ni `sb_secret_...`.** El archivo es público por diseño.
5. En Supabase Authentication → URL Configuration, configura **Site URL** al dominio HTTPS publicado. Añade los dominios de retorno autorizados si luego utilizas recuperación de contraseña.

## 3. Publicación sin servidor

### Opción A: Cloudflare Pages (recomendada para operación real, según términos y límites vigentes)

1. Crea una cuenta en https://dash.cloudflare.com/.
2. En **Workers & Pages → Create application → Pages** selecciona la subida directa de archivos (Direct Upload; el nombre de la opción puede cambiar).
3. Sube el **contenido de la carpeta `site`**, no las tres carpetas SQL. Si pide un archivo comprimido, comprime el contenido de `site/`.
4. El sitio se publicará bajo una URL similar a `https://mesa-clara.pages.dev`. No hay que ejecutar comandos ni mantener un equipo encendido.
5. Verifica que `https://.../config.js` cargue la configuración pública y `https://.../` abra el login.
6. Abre el mismo enlace en los iPhones autorizados; opcionalmente, en Safari usa **Compartir → Agregar a pantalla de inicio**.

### Opción B: Vercel (solo demostración académica en plan Hobby)

1. El plan Vercel Hobby **solo permite uso personal/no comercial**. No lo uses para operaciones comerciales reales de un restaurante sin contratar un plan que permita ese uso.
2. Para probar, lleva la carpeta `site` a un repositorio de GitHub y configura en Vercel el directorio raíz como `site` (framework: Other/Static; sin comando de compilación). El archivo `vercel.json` ya incluye cabeceras básicas.
3. No publiques el contenido de respaldo ni los archivos SQL como parte del sitio.

**Precaución:** el plan Supabase Free puede pausar proyectos con baja actividad durante siete días y tiene cuotas limitadas. No garantiza alta disponibilidad; evalúa plan de continuidad/plan de pago para un negocio dependiente del sistema.

## 4. Entrada sencilla del personal

1. El encargado crea a cada colaborador en **Supabase Authentication → Users**, por correo y contraseña.
2. Al crearse la cuenta, se genera un perfil con rol `consulta` por defecto. El administrador entra en **Mesa Clara → Ajustes → Personal y roles** y asigna `operacion`, `cocina` o `admin` según lo aprobado por el restaurante.
3. Cada persona abre el **mismo enlace** en iPhone o PC e inicia sesión una sola vez hasta que caduque la sesión. La sesión usa Supabase Auth.
4. **No compartir cuentas** entre empleados; cada acción importante queda asociada al usuario.

## 5. Funciones trasladadas a la nube

- **Pedidos:** salón, teléfono y WhatsApp (captura manual); consumo en establecimiento, para recoger o domicilio. Renglones, cantidades, observaciones, código único, copia del precio al capturar, edición antes de empezar cocina, historia de estados.
- **Cocina:** dos estaciones (estufa 1/2), pendiente → preparando → listo → entregado; cancelar hasta entrega. Pantalla con actualizaciones por Realtime y consulta de respaldo cada 45 segundos mientras esté activa.
- **Menú del día:** dos guisados, sopa, agua, postre, precio aprobado, disponibilidad y publicación manual. No publica automáticamente valores sin confirmación.
- **Pagos:** efectivo, transferencia y tarjeta, registro manual de operación verificada, pagos parciales, reembolsos solo admin, nunca se guarda información de tarjetas.
- **Inventario:** ingredientes y unidades, mínimo, entradas/salidas/mermas/ajustes, advertencias por stock bajo, registro de movimientos.
- **Proveedores/compras:** directorio, orden borrador → enviada → recibida, cierre de recepción **atómico e idempotente** (no duplica existencias al recibir dos veces).
- **Recetas:** editor de recetas por platillo a la carta. Solo con cantidades validadas permite activar descuento automático; si falta alguna receta o existencias, no descuenta parcialmente. **La comida corrida siempre queda en modo manual** hasta validar receta integral del día.
- **Reportes:** pedidos, importes, cobros, cuentas pendientes, canales y artículos por periodo (hasta 365 días); compara pedidos no cancelados con el costo registrado de compras recibidas. Este costo no representa todos los gastos ni confirma pagos al proveedor. CSV descargable, respaldo JSON para administración.
- **Seguridad:** cuentas individuales, cuatro roles, RLS, operaciones atómicas, acceso HTTPS, autenticación Supabase; público sin lectura de datos.

## 6. Automatizaciones y límites reales

**Automático al configurarlo:** estados sincronizados entre dispositivos, actualización del tablero de cocina, precio histórico, cálculo de saldo, indicadores, alertas visuales de existencias bajas, registro de movimientos, recepción de compras una sola vez, auditoría de cambios de pedido.

**Opcional y desactivado hasta validar:** descuento de insumos por recetas. Al activar, aplica solo a platillos a la carta con receta completa y existencias suficientes.

**NO automatizado:** publicación de fotos/mensajes por WhatsApp, pedidos a proveedores por correo/WhatsApp, cargos bancarios, facturación CFDI, fiscalidad, disponibilidad offline ni pronóstico de demanda. Requieren aprobaciones, integraciones, costos/servicios externos o datos reales.

## 7. Validaciones para usarlo con personas reales

1. Confirmar dueño/encargado, precios vigentes, menú y qué empleados pueden cobrar o ajustar existencias.
2. Probar con **pedidos ficticios** y luego borrar esos datos del entorno de prueba o iniciar un proyecto Supabase nuevo para producción. No mezclar información ficticia con ventas reales.
3. Crear dos cuentas de prueba y comprobar desde iPhone y PC que un pedido nuevo aparece en Cocina.
4. Probar simultaneidad: registrar dos pedidos al mismo tiempo; los códigos deben diferir y el total debe calcularse con precios guardados.
5. Crear una compra, marcarla enviada y recibida, confirmar que incrementa inventario exactamente una vez; repetir recepción debe fallar.
6. Marcar un ingrediente en mínimo y verificar aviso. Registrar una merma; no debe permitir existencias negativas.
7. Verificar que una cuenta `cocina` no pueda devolver pagos ni gestionar compras, incluso alterando llamadas desde el navegador (protección en PostgreSQL, no solo botones).
8. Verificar opciones de privacidad, protección de direcciones/contactos, respaldo y restauración; realizar copias externas periódicas.
9. Medir tiempos y errores reales. Las cifras de 100/200 pedidos son aproximaciones comunicadas; no se debe afirmar que el sistema ya incrementó las ventas.

## 8. Contenido de la entrega

- `site/` — web para desplegar (HTML, CSS, JS, PWA, config pública).
- `supabase/01_esquema.sql`, `02_funciones.sql`, `03_api.sql` — base de datos y lógica segura.
- `tests/` — comprobaciones estáticas automatizadas (sin cuentas externas).
- `INICIAR_AQUI.md` — esta guía.

## 9. Notas de seguridad y restricciones

- **No he publicado** el proyecto en un dominio ni he podido probar directamente contra una instancia real de Supabase, porque requieren tu cuenta y credenciales; esta versión requiere completar los pasos anteriores y realizar pruebas de integración antes de producción.
- La base de datos contiene información privada sobre clientes. Requiere controles organizacionales, aviso de privacidad adecuado y respaldo confiable.
- Si el sistema deja de conectarse, puede ser internet o suspensión/cuota del servicio gratuito. Ten preparado un procedimiento temporal de pedidos en papel.
- La exportación JSON mediante navegador es útil para pequeñas operaciones; para grandes volúmenes usa los respaldos y herramientas de base de datos de Supabase y verifica restauraciones.

## Referencias oficiales

- Supabase, autenticación: https://supabase.com/docs/guides/auth
- Supabase, RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase, funciones: https://supabase.com/docs/guides/database/functions
- Supabase, Realtime: https://supabase.com/docs/guides/realtime/postgres-changes
- Supabase, precios y pausas: https://supabase.com/pricing y https://supabase.com/docs/guides/platform/free-project-pausing
- Cloudflare Pages: https://developers.cloudflare.com/pages/
- Vercel Hobby: https://vercel.com/docs/plans/hobby
