# Histórico de precios (Compras, solo admin)

- Tarjeta **Histórico de precios** en Compras → `/compras/historico-precios` (`src/pages/HistoricoPrecios.tsx`), permiso `analisis_ventas.view`. Del Power BI «INDONESIA TODO» (07/12/2026).
- Cadena: `pedirPrecios` → `/api/sql/analisis-ventas` modo `precios` → puente acción `historico_precios` → `accionPrecios` (`puente-sql/analisis-ventas.js`), SQL `puente-sql/sql/historico-precios.sql`.
- **Datos**: modificaciones de precios de Dragon en **DRAGONFISH_INDOD**: `ZooLogic.MODPRE` (cabecera: fecha, vigencia, usuario, anulada) y `MODIPRECDET` (renglones: CODPRELIS = precio anterior, CODPREACT = nuevo, lista); nombres de listas en `LPRECIO`. Solo renglones donde el precio cambió, no anuladas, desde `PUENTE_PRECIOS_DESDE` (2024-01-01). Cache 10 min; «Actualizar» fuerza.
- **Altas** (anterior ≤ 0) y **quitados** (nuevo ≤ 0, ej. sacar una oferta) van aparte: no cuentan en suben/bajan ni en el % de aumento, que es la **mediana** (el promedio se disparaba).
- Pantalla: filtros (listas, usuarios, tipificaciones, buscar), 8 KPIs (suben/bajan/altas/quitados filtran la tabla), evolución por semana/mes, resumen por lista, tabla de cambios con Excel.
