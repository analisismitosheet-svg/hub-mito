# Stock y venta (Compras, solo admin)

- Tarjeta **Stock y venta** en Compras → `/compras/stock-venta` (`src/pages/StockVenta.tsx`), permiso `analisis_ventas.view`. Replica las páginas VENTAS/STOCK y STOCK y VENTA DETALLADO del Power BI «INDONESIA TODO» (07/12/2026).
- Cadena: `pedirStockVenta` (`src/lib/analisisVentas.ts`) → `/api/sql/analisis-ventas` modo `stock_venta` → puente acción `stock_venta` → `accionStockVenta` en `puente-sql/analisis-ventas.js`.
- **Stock** = foto de hoy (`foto(hoyDia())`, `sql/stock-fecha.sql`) con columna **tránsito** (`COMB.ENTRANSITO`); **venta** = la memoria de [[Análisis ventas]] del período elegido.
- Bases: «sin NOMED» (por defecto), solo locales o todo. Filtros de locales, tipificaciones y artículo.
- KPIs: stock, tránsito, stock + tránsito, vendido (unid. y $), **% vendido = venta / (venta + stock + tránsito)**. Tarjetas «Stock y venta x …» ordenadas como la página STOCK y VENTA DETALLADO del PBI: 3 columnas (Locales | Proveedor, Color, Talle en columnas verticales | Material, Grupo, Género, Familia, Línea, Temporada), barra amarilla = stock + tránsito y verde = cantidad venta con el número al final (tocar una fila filtra; el % vendido en el tooltip). Tabla artículo › color › talle con Excel.
