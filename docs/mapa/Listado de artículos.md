# Listado de artículos (Compras, solo admin)

- Tarjeta **Liquidación x** (antes «Listado de artículos», renombrada el 10/12/2026) en Compras → `/compras/listado-articulos` (`src/pages/ListadoArticulos.tsx`), permiso `analisis_ventas.view`. Replica la tabla de artículos del Power BI que mandó el usuario el 10/12/2026 (columnas CODIGO … PUBLICADO), con sus segmentaciones.
- Cadena: `pedirListado` (`src/lib/analisisVentas.ts`) → `/api/sql/analisis-ventas` modo `listado` → puente acción `listado_articulos` → `accionListado` en `puente-sql/analisis-ventas.js` + `puente-sql/sql/listado-articulos.sql` (7 s, cache 1 h; «Actualizar» fuerza). Necesita el puente reiniciado.
- **Filtros**: ID + adicional (busca todas las palabras en código y descripción), Todo / CF-ZTH / Marcas (`origen`), «Stock y venta de» solo locales (excluye `NO_MINORISTAS`) o todas las bases, Locales, y las 8 tipificaciones de `FILTROS`. Por defecto solo artículos con stock, venta en 12 meses, pedido este año o ingreso en los 2 años; el tilde «Incluir artículos sin stock ni movimiento» trae los ~98.000.
- **Columnas**:
  - Precio público = `vw_DIM_ARTICULO.PRECIO_PUBLICO`; Outlet = lista `OUTLET` vigente de `DRAGONFISH_GRALPAZ`; Publicado = `vw_DIM_ARTICULO.PUBLICADO`; descripción = `ARTICULO_ADICIONAL`.
  - Total stock = foto de stock de hoy de todas las bases; Stock = solo las bases elegidas (locales / filtro Locales).
  - 1 año / 7 meses = unidades vendidas en las bases elegidas (memoria de [[Análisis ventas]]), hasta ayer.
  - Pedidos este año = `PEDCOMPRA`/`PEDCOMPRADET` de INDOD no anulados desde el 1/1.
  - Último ingreso / Cuánto / Días = remitos de compra de INDOD y POLO52 por `FALTAFW` desde el 1/1 de hace dos años (igual que `DWH.vw_DIM_REMITOS_COMPRA_COMPLETO` del PBI): fecha del último, **total** ingresado (no el último remito; verificado contra la planilla) y días hasta hoy. Se suma la entrada FABRICA → MITO; las marcas propias que entran por movimientos internos (MITO, NOMED) quedan vacías, como en el PBI.
- Pantalla: KPIs, tabla con orden por columna (lo ordena el puente antes de cortar en 3000), Excel con los mismos títulos que la planilla (hasta 25.000 filas, ~3 MB).
