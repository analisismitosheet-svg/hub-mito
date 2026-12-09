# Salud del sistema y auditoría

Pantalla: **Sistemas → Salud del sistema** (`/sistemas/salud`, `SaludSistema.tsx`), permiso `sistemas.salud.view` (pestaña Auditoría: `sistemas.auditoria.view`; pestaña Avisos: solo admin). SQL: `sql/salud_y_auditoria.sql` (aplicado 09/12/2026).

## Salud
- Tabla `salud_procesos`: una fila por proceso con `ultimo_ok_at`, `ok`, `detalle`, `errores_seguidos`, tolerancia `max_sin_ok_min` y `errores_para_aviso`.
- **Latido**: cada script programado del puente tiene `require('./latido')('<nombre>')` arriba de todo (`puente-sql/scripts/latido.js`). Al salir manda ok (código 0), la última línea de consola y la duración a la RPC `registrar_latido` (valida el `PUENTE_TOKEN` contra `puente_secreto`, como `publicar_urls_puente`). Un proceso nuevo se agrega solo con `activo = false`. `LATIDO=0` lo apaga. Las corridas de un solo pedido de `tn-estados` (`--pedido=`) no cuentan.
- **Externos** (`puente-principal`, `puente-respaldo`, `agentes-ia`): los prueba Vercel (`/health` del puente y `/api/salud` de mito-server).
- **Revisión**: pg_cron `salud-sistema` cada 5 min → `GET /api/informe?evento=salud` (`src/lib/saludServidor.ts`). Estados en `src/lib/salud.ts`: `falla` (errores seguidos ≥ umbral) y `atrasado` (sin OK en la tolerancia) avisan por Telegram **solo en el cambio** (`estado_avisado`), y avisa también cuando vuelve.
- A quién: tabla `salud_contactos` (solo admin; no en `config_app`, que la leen todos los aprobados). Tienen que estar vinculados al bot de Telegram. Botón «Mandar prueba» → `POST /api/informe {salud:'probar'}`.

## Auditoría
- Tabla `auditoria` (1 año, pg_cron `auditoria-limpieza`). Trigger genérico `private.auditar(<columnas clave>)`, se engancha con `private.auditar_tabla('tabla', 'col1', ...)`.
- Registra alta / cambio (solo campos que cambiaron, `{campo: [antes, después]}`) / baja con usuario y mail. **Sin `auth.uid()` (syncs, service role) no registra.** Si falla, avisa con warning y nunca frena el cambio.
- Tablas: usuarios, roles y permisos, config_app, sql_conexion, locales, ordenes_compra, clientes, guías, facturación fábrica, NC, empleados, novedades, carga horaria, informes y contactos, franquicias_clientes, requerimientos, objetivos y feriados, mapeo_deposito, tapera_ocultos, transportes, salud_contactos.
- Botón `<BotonHistorial tabla registro />` (`src/components/HistorialAuditoria.tsx`, RPC `historial_registro`): hoy en Órdenes de compras (detalle) y Usuarios. Para sumarlo a otra pantalla: la tabla tiene que estar auditada y `registro` es la clave unida con «|».
