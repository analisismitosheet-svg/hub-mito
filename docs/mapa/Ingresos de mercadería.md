# Ingresos de mercadería (fecha y cantidad del primer ingreso)

Relevado el 30/11/2026 con consultas de solo lectura al principal (M1T0O1\ZOOLOGIC), para la solapa «Ingresos que vuelan» de `mockups/compras-planificacion.html`.

## Pantalla `/compras/ingresos-vuelan` (30/11/2026)
- Solapa **⚡ Ingresos que vuelan** de [[Planificación de compras]] (`IngresosVuelanContenido` de `src/pages/IngresosVuelan.tsx`; la ruta sola sigue andando). Permiso **`analisis_ventas.view`** (el mismo de Análisis ventas: rol compras y admin).
- Cadena: `src/lib/ingresosVuelan.ts` → `POST /api/sql/analisis-ventas` con `modo: 'vuelan'` (`src/lib/analisisVentasApi.ts`) → Puente `ingresos_vuelan`. Mientras el puente calcula, la pantalla repregunta cada 5 s. «Actualizar» manda `forzar`.
- Parámetros editables (ventana, mínimo aceptado, % 14 días, × línea, vendidas mínimas, lead time), KPIs, una tarjeta por artículo que vuela (curva de venta acumulada y stock con los días sin stock, talles, locales, motivos, recompra, curva de talles agotados y sugerencia de transferencia de locales quietos a vacíos), tabla «En observación» con avisos, supuestos y Excel (dos hojas).
- Dev: launch «mock-analisis-ventas» (:4181, apunta a la copia del puente en :3199) + «puente-copia» + «hub-mito-dev».

## Acción del Puente `ingresos_vuelan` (30/11/2026)
- `puente-sql/ingresos-vuelan.js` + `sql/ingresos-locales.sql`, registrada en `server.js`. Solo lectura. Parámetros: `ventana` (30), `min` aceptado (20), `pct14` (40), `mult` × línea (2), `lt` (30, supuesto), `rev` (14), `vend_min` (5), `forzar`.
- Lee solo las bases de los **locales** (`STOCK_PUBLICO_LOCALES`, cada una en su servidor) con 90 días de aceptaciones; tarda ~40 s, queda en memoria 30 min y mientras calcula contesta `{ estado: 'calculando' }` (igual que Stock a una fecha).
- Ingreso **nuevo** = el artículo no había entrado a ningún local en los 180 días anteriores a la ventana (los que sí van en el 5.º resultado y se descartan). Se excluyen `REDO*` y las bolsas.
- **Días con stock exactos**: stock de hoy (`COMB`) − cambios de `ADT_COMB` día por día, solo de estos artículos (mismo método que Stock a una fecha, pero sin pedir una foto por día).
- **Venta**: de la memoria de Análisis ventas (`analisisVentas.ventasDe`, días cerrados, hasta ayer); nombre, proveedor, línea y costo de `analisisVentas.articuloInfo`.
- × línea = venta por local-día con stock en los primeros 14 días ÷ la de todos los ingresos nuevos de su línea juntos. Con la mediana casi todo daba 8× (la mayoría de los ingresos vende muy poco); aun ponderado, solo alerta si además vendió ≥ la mitad del % de 14 días. Sin al menos `vend_min` unidades vendidas no alerta. Un local en 0 cuenta como «agotado» solo si se vació vendiendo.
- Prueba del 30/11/2026: 505 ingresos nuevos en 30 días (14.322 u. aceptadas), 18 alertas (2 urgentes). Ej.: Polo Ocean O'Neill, Nuevo Centro aceptó 14 el 12/11 y vendió 13.

## Regla (decisión del usuario, 30/11/2026): la fecha de ingreso es cuando el LOCAL ACEPTA la mercadería
- En la base del local, aceptar genera un **movimiento de stock de entrada**: `MSTOCK` con `DIRMOV = 1`, cargado por el **usuario del local** (`UALTAFW` = `NCENTRO.INDONESIASHOP@GMAIL.COM`, `STOCK.…`, `DINO20.…`, `MUNOZ.…`; en Polo 52 `POLO`). Fecha y hora = `FALTAFW` + `HALTAFW` (`FECHA` es el mismo día). `ORIGDEST` = quién lo mandó (INDOD, MITO, POLO52, otro local), `REMITO` = «R 0001-00131292». Renglones en `DETMSTOCK` (`NUMR` = `MSTOCK.CODIGO`): `MART`, `CCOLOR`, `TALLE`, `CANTI`.
- **No usar `MTRANS`** para la fecha: es la transferencia que importa sola el usuario `KINO` (`ESTTRANS = 'RECIBIDO'`) cuando se emite el remito, **antes** de que llegue. Se cruza con el `MSTOCK` por `ORIGDEST` + `REMITO`.
- Demora transferencia → aceptación (sep–nov 2026): Nuevo Centro 97 h promedio (máx. 28 días, 82 remitos sin aceptar), Espinosa 95 h, Rivera 76 h, Dino 126 h, Muñoz 61 h. **Polo 52: 632 h (~26 días), máx. 82, 247 sin aceptar.** Lo que no se aceptó todavía no cuenta como ingreso.
- `PROCSTOCK` viene en 0 en `DETMTRANS` y `DETMSTOCK`: no sirve para filtrar.
- El remito de compra de INDOD y la entrada desde FABRICA (abajo) dicen cuándo entró **a la empresa**; para «días desde el ingreso» en un local manda la aceptación del local.

## Mercadería comprada → `DRAGONFISH_INDOD.ZooLogic.REMCOMPRA` + `REMCOMPRADET`
- Remito de compra (`DESCFW` «REMITODECOMPRA R …»). Cabecera: `FFCH` (fecha; igual a `FALTAFW` en el 100 % de 2026), `FPERSON` (proveedor), `NUMINT`, `ANULADO`. Renglones (`CODIGO` = `CODIGO` de la cabecera): `FART`, `FCOLO`, `FTALL`, `FCANT`.
- 2026: 768 remitos, ~496.000 u., 3.329 artículos. Las otras bases casi no tienen: NOMED (56 remitos, unidades con decimales: insumos) y POLO52 (hasta el 09/01/2026).
- 1/3 de las líneas se atan a la OC: `AFETIPOCOM = 38` (pedido de compra) + `AFE_COD`/`AFENUMCOM`. El resto no tiene vínculo.
- `PROCSTOCK` viene en 0 en todas las líneas: no sirve para filtrar.
- INDOD remite lo que entra **el mismo día o casi** (`COMPROBANTEV` `FACTTIPO = 11`): sobre todo a `POLO52` (327.000 u. en 2026) y directo a los locales (`NCEND2`, `ESPID`, `BUSTD`, `LIBED`, `9DEJU2`…).

## Marcas propias (Zimith, Captain Fin) → no tienen remito de compra
- Recorrido: `DRAGONFISH_FABRICA` manda a los talleres y recibe la prenda terminada (`MSTOCK` + `DETMSTOCK`, `ORIGDEST` = taller, `DIRMOV` 2 sale / 1 vuelve), y después entra a **`DRAGONFISH_MITO.ZooLogic.MSTOCK` con `ORIGDEST = 'FABRICA'` y `DIRMOV = 1`** (311 movimientos en 2026). Renglones en `DETMSTOCK` (`NUMR` = `MSTOCK.CODIGO`): `MART`, `CCOLOR`, `TALLE`, `CANTI`. Fecha = `MSTOCK.FECHA`.
- `MSTOCKDESDEPROD` (producción) está vacía en MITO y en FABRICA: no se usa.

## Cuánto cubre
- Nuevo Centro, sep–nov 2026: de 19.860 u. vendidas, 14.316 (72 %) son artículos con remito de compra en INDOD, 153 solo en NOMED y 5.391 sin remito de compra (marcas propias, bolsas, `REDO*` de redondeo).

## Ojo: «primer ingreso» va por partida, no por código
- De los 401 artículo+color que entraron en noviembre, 291 son nuevos, 82 ya se habían comprado en 2026 y 28 en años anteriores. Para medir si un ingreso vuela hay que tomar **la partida** (el ingreso de esa temporada; por ejemplo, el primero después de un hueco largo sin ingresos o con stock en 0), no el primer ingreso histórico del código.
- Llegada a cada local: ver la regla de arriba (`MSTOCK` `DIRMOV = 1` del usuario del local). Ver también [[Mapeo Polo 52]] para `MTRANS`/`DETMTRANS`.
