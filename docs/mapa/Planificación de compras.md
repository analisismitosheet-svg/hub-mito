# Planificación de compras (`/compras/planificacion`)

Tarjeta **Planificación de compras** en Compras (`src/pages/PlanificacionCompras.tsx`, ícono ClipboardList). Permiso **`analisis_ventas.view`** (rol compras y admin). Maqueta aprobada: `mockups/compras-planificacion.html`. Armada el 30/11/2026.

## Cadena
- `src/lib/planificacion.ts` → `POST /api/sql/analisis-ventas` con `modo: 'plan'` (`src/lib/analisisVentasApi.ts`) → Puente `planificacion_compras` → `puente-sql/planificacion.js`.
- El puente **solo junta datos por artículo** (~13.000 filas, 1,5 MB, en columnas): stock con tránsito, costo y proveedor del último **Stock valorizado** (lo renueva si tiene más de 1 h; si no hay, contesta `calculando`), y de la memoria de **Análisis ventas** (`analisisVentas.resumenVentas`) la venta de 12 semanas por semana, el monto y el último día con venta desde 2024. Demanda = locales + MITO mayorista, sin depósitos ni bases internas (`FUERA`: POLO52, INDO, INDOD, TX-POLO, FABRICA, CENTRALD, NOMED, OUTLETD). Saca `REDO*` y bolsas.
- **Todos los cálculos** están en `src/lib/planificacion.ts → calcular()`, en el navegador: así cambiar un parámetro recalcula al instante.
- MOQ, múltiplo y ofertas por proveedor: tabla **`compras_proveedor_param`** (`sql/compras_proveedor_param.sql`, aplicado; RLS con `private.tengo_permiso('analisis_ventas.view')`, trigger que pone `updated_at`/`actualizado_por`). Se cargan en la solapa **Proveedores**; guardar una fila vacía la borra.

## Cálculos
- Venta diaria = 12 semanas ÷ 84; si las últimas 3 semanas están en 0 con stock 0 («venta cortada»), se usa la de las semanas con venta. Desvío diario = desvío semanal ÷ √7.
- **Sin lead time** (11/12/2026, lo pidió el usuario: «es un dato que no me sirve»). Se reemplazó por **días a cubrir** (`cubrir`, 45 por defecto ≈ los viejos 30 de LT + 14 de revisión, así las cantidades no saltan) y **crítico si cobertura <** (`critico`, 15). La columna `lead_time` de `compras_proveedor_param` queda en la base pero ya no se lee ni se escribe.
- Cobertura = stock (con tránsito) ÷ venta diaria · rotación = venta × 365 ÷ stock · stock de seguridad = Z × desvío × √cubrir · punto de pedido = venta × cubrir + SS · cantidad = venta × cubrir + SS − stock, al múltiplo y al MOQ.
- Estados: obsoleto (con stock, sin venta hace > `obs` días o nunca desde 2024), quiebre (stock 0), crítico (cobertura < `critico`), reponer (≤ punto de pedido), sobrestock (cobertura > `sobre`), OK.
- **Agotado viejo** (30/11): stock 0 y sin venta hace más de `agotado` días (28): fin de temporada o discontinuado; **no se sugiere comprar** (la cantidad calculada queda a la vista y se puede cargar a mano). Sin esto, 1.300 «quiebres» inflaban la compra a $ 343 M.
- Prioridad: puntaje = riesgo 45 + margen aportado 35 + venta 20 − 30 si sobrestock. P1 = quiebre/crítico que vende ≥ 3 u./mes o puntaje ≥ 60; P2 ≥ 40; P3 el resto con compra; Liquidar = obsoleto o cobertura > 2 × `sobre`.
- Precio = **precio real cobrado** (monto ÷ unidades de las 12 semanas, ÷ 1,21), no una lista.
- **Ojo con el costo (hallazgo del 30/11/2026)**: en ~1.900 artículos de marcas (Rusty, Billabong, Rip Curl, Volcom, Complot, Vans, Lacoste…) la **lista Compra (LISTA0 de INDO) tiene el precio de venta sin IVA**, no el costo (cociente precio cobrado ÷ lista entre 0,8 y 1,05; ej. Lacoste L001 cobrado $ 149.000, LISTA0 $ 123.967 = 149.000 ÷ 1,2). Ahí el margen queda sin medir (alerta «Costo ≈ precio de venta») y la inversión está sobreestimada (~$ 107 M de lo sugerido ese día). Solo debajo de 0,8 se marca «Costo mayor al precio» y no se sugiere comprar. Afecta también a Stock valorizado. Pendiente: que Compras confirme de dónde sale el costo real de las marcas.
- Fotos del 30/11/2026: stock $ 9.225 M, cobertura 276 días, 692 en riesgo de quiebre activo, $ 8.268 M (90 %) en sobrestock + obsoleto, inversión sugerida $ 359 M con LT supuesto 30 días en todos.

## Por temporada (11/12/2026)
- Selector arriba de la pantalla: **Reposición continua** (todo lo de arriba) | **Por temporada** (`?modo=temporada`, `src/pages/PlanTemporada.tsx`, cálculos en `src/lib/planTemporada.ts`).
- Planifica una temporada con la venta real de la misma temporada del año anterior. Ej.: **Invierno 2027** = venta del 01/03/2026 al 30/09/2026; **Verano 2027/28** = 01/09/2026 al 28/02/2027. Las fechas y las temporadas se pueden cambiar a mano («Otras fechas»).
- Temporada del artículo = `ID_TEMPORADA` del maestro (`vw_DIM_ARTICULO`): **1 Verano, 2 Continuo, 3 Invierno, 4 Primavera**; el año (`AÑO`) es la colección (26 = 2026). Entran los artículos de esa temporada de **cualquier colección** (los chips «Colecciones» sacan años). Verificado con la venta mensual: Invierno vende de marzo a septiembre; Verano de septiembre a marzo.
- Puente: `planificacion_compras` con `{ temporada: { desde, hasta, temps } }` → `planificacion.js → temporada()` usa `analisisVentas.ventasVentana()` (memoria de Análisis ventas, desde 2024, con talle) + el stock valorizado; nombres de proveedor/línea/grupo/material de `D:\memoria ia\reparto-opciones.json`. Invierno 2026: 2.578 artículos, ~440 KB, ~12 s la primera vez (carga del disco).
- Cálculo por grupo (proveedor, línea, grupo, género o material; la colección nueva trae códigos nuevos, por eso no es por artículo): **a comprar = (vendido + venta perdida) × (1 + crecimiento %) × (1 + colchón %) − stock de hoy × % que se vende**. Por defecto 0 % / 10 % / 70 %.
- **Venta perdida**: artículo sin stock hoy, con ≥ 6 u. vendidas, que dejó de vender más de 14 días antes del fin de la base: ritmo (vendido ÷ días entre primera y última venta, mín. 14) × días que faltaban, como mucho lo vendido.
- Inversión = a comprar × costo promedio ponderado por lo vendido (lista Compra de INDO: mismo problema de costo ≈ precio en marcas, ver arriba). Sell-through base = vendido ÷ (vendido + stock de hoy).
- Detalle de cada grupo: en qué meses se vendió (marca el mes en que pasó el 5 %: la mercadería tiene que estar antes), curva de talles con las unidades a comprar repartidas, y artículos con su venta perdida. Excel con dos hojas (por grupo con meses y compra por talle; artículos).
- Foto del 11/12/2026, Invierno 2027 con parámetros por defecto: vendido 78.324 u., perdida 2.921 u., stock de invierno 59.445 u., a comprar ~48.800 u. ≈ $ 1.368 M a costo.

## Filtros (11/12/2026)
- Los de siempre de Dragon, con `FiltroDesplegable` como Análisis ventas: **Locales, Proveedor, Material, Temporada, Año, Línea, Familia, Género, Grupo** (`FILTROS` de `src/lib/reparto.ts`). Mandan en toda la pantalla (KPIs, solapas, Excel).
- Los de artículo filtran en el navegador antes de `calcular()`: el puente manda por artículo `mat, temp, anio, flia, gen` (además de `prov, linea, grupo`) y `nombres` (los del Reparto manual, `D:\memoria ia\reparto-opciones.json`). Con un puente sin reiniciar esas columnas llegan vacías y esos filtros no ofrecen opciones.
- **Locales** vuelve a pedir al puente con `locales: [...]` (pasa por `analisisVentasApi.ts`, que lo valida): la venta es solo la de esos locales (sin el corte de depósitos) y el stock con tránsito es la suma de sus bases, del detalle por base del mismo Stock valorizado (`porBase`). NVOCED2/9DEJUL2/RUTA9D2 se juntan con NVOCED/9DEJULIO/RUTA9D. Sin locales elegidos queda como antes (venta locales + MITO, stock de todas las bases). Ej. del 11/12: DINOD 3.232 artículos, 15.391 u. de stock, 5.868 u. vendidas en 12 semanas.
- Al cambiar los locales se borran las cantidades corregidas a mano.

## Pantalla
- Parámetros (nivel de servicio, días a cubrir, crítico, sobrestock, obsoleto, quiebre activo), filtros, KPIs y solapas: **1 Supuestos y datos** (orígenes, fórmulas, supuestos, inconsistencias), **2 Análisis** (tabla con filtros por estado/prioridad/proveedor, de a 100 filas, cantidad editable, detalle por semana al tocar), **3 Priorización** (orden con barra del puntaje y acumulado, por proveedor, oportunidades), **4 Riesgos**, **5 Resumen ejecutivo** (acciones e inversión por prioridad), **⚡ Ingresos que vuelan** (`IngresosVuelanContenido` embebido, ver [[Ingresos de mercadería]]) y **Proveedores** (MOQ, múltiplo y ofertas). `?tab=` abre una solapa. Excel de lo filtrado.
- `/compras/ingresos-vuelan` sigue andando sola; la tarjeta del menú ahora es Planificación.
- Dev: launch «puente-copia» + «mock-analisis-ventas» + «hub-mito-dev».
