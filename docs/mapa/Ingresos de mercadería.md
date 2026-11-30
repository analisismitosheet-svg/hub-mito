# Ingresos de mercadería (fecha y cantidad del primer ingreso)

Relevado el 30/11/2026 con consultas de solo lectura al principal (M1T0O1\ZOOLOGIC), para la solapa «Ingresos que vuelan» de `mockups/compras-planificacion.html`. Todavía no hay pantalla ni sync.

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
- Llegada a cada local: `MSTOCK`/`MTRANS` con `DIRMOV = 1` en la base del local (ver [[Mapeo Polo 52]] para `MTRANS`/`DETMTRANS`).
