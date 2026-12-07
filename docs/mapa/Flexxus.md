# Flexxus

Área **Administración** → `/administracion/flexxus` (`Flexxus.tsx`, permiso `flexxus.view`; los admins lo ven siempre). Solo lectura.

Flujo: `src/lib/flexxus.ts` → `GET /api/sql/flexxus?consulta=…` (`src/lib/flexxusApi.ts`, colgado de `api/sql/[ruta].ts`) → Puente SQL `{ accion: 'flexxus' }` (`puente-sql/flexxus.js`, cache 2 min) → servidor vinculado `FLEXXUS` del SQL local → Firebird 2.5 en M1T0O1. Conexión y clave: ver [[Puente SQL y syncs]].

## Solapas
- **IVA**: en Flexxus `TOTAL` es **sin IVA** (el con IVA es `TOTAL + IVA1 + IVA2`, así lo arma `VISTADEUDACLIENTES`). Ventas y los dos saldos muestran Sin IVA · IVA · Con IVA; en los saldos el sin IVA de cada pendiente es proporcional al neto / total de su comprobante (los CI no tienen IVA). Los tramos de antigüedad se ven con o sin IVA (selector).
- **Ventas** (`ventas`): `CABEZACOMPROBANTES` con `CLASECOMPROBANTE = 0` y sin anular (las NC ya vienen negativas). Son las del mayorista; las de los locales entran a Flexxus como asientos.
- **Saldos de clientes** (`saldos`): `VISTADEUDACLIENTES` (`DEBE` = lo pendiente, con IVA) + `CLIENTES` + el comprobante para el IVA. Antigüedad por vencimiento; las NC y pagos sin aplicar se descuentan de la deuda más vieja. Columna Vencimiento = el más viejo impago + próximo.
- **Saldos de proveedores** (`proveedores`): no hay vista; se arma de `CABEZACOMPRAS` (`TOTAL + IVA − PAGADO`, cuenta corriente, sin anular) + `PROVEEDORES`. Fuera: remitos `RE/RI/INA` y las `EGA` «Anulación RT» del proveedor −1. Los `CI` son pagos a cuenta / anticipos y restan. Los `RDC` (remitos de devolución sin NC, desde 2016) van aparte en «Devol. sin NC» y **no suman** (decisión del usuario, 28/11/2026). Filtro Les debemos / A favor / Todos; tarjetas separan deuda a pagar de saldo a favor.
- **Asientos** (`asientos`, hasta 93 días): `CABEZAASIENTOS` + `CUERPOASIENTOS` + `PLANDECUENTAS`. Usuario: manuales de `ASIENTOSMANUALES` (orden 1 = alta, >1 = ediciones); automáticos por `COMPROBANTESASIENTOS` (ORIGEN `I` → `CABEZACOMPROBANTES`/`CABEZAPAGOS`, `E` → `CABEZACOMPRAS`/`CABEZAPAGOSCOMPRAS`). Los automáticos no tienen historia de edición.
- **Sumas y saldos** (`balance` + `mayor` al desplegar una cuenta): reglas del contador (`armarBalance` en `flexxus.ts`):
  - cuentas 1, 2 y 3 arrastran saldo: apertura del ejercicio + movimientos desde el inicio del ejercicio hasta el día anterior al rango;
  - las de resultado (4 y 5) arrancan en 0;
  - **Resultados no asignados** (`3300000001`) suma en su saldo inicial el resultado del inicio del ejercicio al día anterior al rango;
  - los asientos automáticos de apertura/cierre (`CODIGOAGRUPACION = 13`) no son movimiento; la apertura va al saldo inicial. En 2026 hay dos pares de apertura (la segunda ajusta la primera): se suman todos.
  - El rango tiene que quedar dentro de un ejercicio (`EJERCICIOS`).
  - **Columnas a elección** (Saldo inicial, Debe, Haber, Saldo final, Mov.), recordadas en el navegador (`localStorage flexxus.sys.columnas`).
  - **Agrupar por** «Plan Flexxus» (rubro de primer nivel) o «Clasificación» propia: Clasificación → Rubro → Nota con subtotales, como la planilla del contador; «Ver cuentas» abre el detalle. Lo no clasificado va a «Sin clasificar».
- **Clasificación de cuentas**: tabla `flexxus_clasificacion` en Supabase (`sql/flexxus_clasificacion.sql`; cuenta → clasificación, rubro, nota). No toca Flexxus. Ver con `flexxus.view`, editar con `flexxus.clasificar`. Se guarda al salir de la casilla; con tildes se asigna a varias cuentas a la vez. Las sugerencias salen de lo ya cargado.
- **Centros de costo** (`centros`): `APROPIACIONCENTROSCOSTO` (por línea de asiento, `MONTO <> 0`) + `CENTROSCOSTO` / `RUBROSCENTROSCOSTO`. Ingresos = cuentas 51…, costos = 4…, gastos = resto de 5…. Lo no apropiado va a «Sin centro de costo asignado».

## Desarrollo
`mock-flexxus` en `.claude/launch.json` (`scripts/mock-flexxus.mjs`, :4179, apunta a la copia del puente en :3199); vite proxyea `/api/sql/flexxus`. Al tocar `flexxus.js` o `server.js` hay que reiniciar el puente.

## Cruce con Dragon (07/12/2026)
- Las ventas de los locales entran por asiento diario en `5101010xxx VENTAS <local>`; la web en `5101040001 VENTAS MINORISTA WEB`. Montos **sin IVA** (Dragon: `FTOTAL − FIMPUESTO`).
- **Web**: Flexxus = **caja 9** de DRAGONFISH_9DEJUL2 (al centavo), no el punto de venta 39. Las facturas del pto 39 hechas en la caja 1 (facturas A a empresas, $ 763.058 en 2026) Flexxus las asienta en `5101010017 VENTAS 9 DE JULIO`; el hub (Objetivos, Tiendanube) las cuenta como web.
- **9 de Julio**: Flexxus = todo lo que no es caja 9, incluidas las facturas **manuales** `FACTURA B 0065-…`. Por eso desde el 07/12/2026 el criterio de venta del hub suma `FACTURA%` / `NOTADECREDITO%` (ver [[Puente SQL y syncs]]).
