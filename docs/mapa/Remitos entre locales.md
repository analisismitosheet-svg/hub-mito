# Remitos entre locales (área Stock, en maqueta)

Área nueva **Stock** con la app «Remitos entre locales»: ¿llegó a la base del destino y lo aceptó el local? **En el hub (04/12/2026)**: área `stock` en `src/config/areas.ts` con la tarjeta `stock-remitos` → `/stock/remitos` (`src/pages/RemitosLocales.tsx`, permiso `stock.remitos.view`). La ven el admin y el rol **`stock`** (`sql/rol_stock.sql`, aplicado: `area_stock.view` + `stock.remitos.view`; asignado a Lucas). El acceso directo **Control de Locales** suma el área `stock` en `areaIds`, así lo ve el rol stock. Maqueta: `mockups/stock-control-remitos.html` (estados No llegó a la base / Sin aceptar +2 días / Faltante / De más / Entrada sin salida; solapas Por remito y Por local destino; filtro 7/15/30 días o Desde/Hasta).
- **Decisión del usuario (04/12/2026): por defecto se cargan solo los remitos con diferencia**, para que la consulta sea liviana: comparar en el SQL y devolver solo los que no llegaron a la base, los aceptados con otra cantidad, las entradas sin salida y los que llevan más de 2 días sin aceptar. Un tilde **«Ver todo»** (apagado, «más lento») trae también los que llegaron bien y los recién emitidos.

## De dónde sale cada paso (relevado 04/12/2026, solo lectura, réplicas de DESKTOP-OA4GU6I)
- **Salió**: en la base del origen, `COMPROBANTEV` `FACTTIPO = 11`, `ANULADO = 0`. En 9 de Julio (`DRAGONFISH_9DEJUL2`) los remitos a locales van por el **punto de venta 65**; el PV 1 son los remitos web (cliente = persona). El destino se reconoce por `FCLIENTE` (nombre, ej. «INDONESIA, NUEVO CENTRO 2»; `FPERSON` es un código numérico). Unidades: `COMPROBANTEVDET.FCANT`.
- Número para cruzar: `'R ' + PV con 4 dígitos + '-' + FNUMCOMP con 8 dígitos` → «R 0065-00011351».
- **Llegó a la base**: en la base del destino, `MTRANS` con `ORIGDEST` = código del origen (9 de Julio = `9DEJU2`) y el mismo `REMITO`; `ESTTRANS = 'RECIBIDO'`, fecha/hora `FALTAFW` + `HALTAFW`.
- **Aceptado**: `MSTOCK` `DIRMOV = 1`, mismo `ORIGDEST` + `REMITO`; renglones en `DETMSTOCK` (`NUMR` = `MSTOCK.CODIGO`, `CANTI`).
- Las tablas de las dos réplicas tienen distinta intercalación: comparar `REMITO` con `COLLATE DATABASE_DEFAULT`.

## Prueba 9 de Julio → Nuevo Centro (`DRAGONFISH_NVOCED2`), desde 01/09/2026
- 140 remitos: **ninguno faltó en la base de Nuevo Centro**. Sep 46, oct 43, nov 42 aceptados; 8 en la base sin aceptar (30/11 al 03/12: 11236, 11243, 11251, 11267, 11283, 11294, 11320, 11331).
- Ojo: la réplica de 9 de Julio puede ir atrasada (el 04/12 Nuevo Centro ya tenía en `MTRANS` el R 0065-00011351 de ese día y en `DRAGONFISH_9DEJUL2` todavía no estaba). Para «no llegó a la base» hay que mirar remitos con algunas horas de antigüedad.
- Falta: el remito concreto que el usuario vio que no llegó (no apareció en la prueba), comparar unidades por renglón y armarlo para todos los locales.

## Pantalla y Puente (04/12/2026)
- Cadena: `src/pages/RemitosLocales.tsx` → `src/lib/remitosLocales.ts` → `POST /api/sql/remitos-locales` (`src/lib/remitosLocalesApi.ts`, cuelga de `api/sql/[ruta].ts`) → Puente acción `remitos_locales` (`puente-sql/remitos-locales.js` + `puente-sql/sql/remitos-locales.sql`). Solo lectura. Mientras calcula contesta `calculando` y la pantalla repregunta cada 4 s; caché 5 min por rango de fechas; máx. 62 días.
- Lee las 21 bases (tabla `LOCALES` de `remitos-locales.js`: código de origen, base, servidor, nombre, códigos como cliente) en los dos servidores: réplicas de esta PC y el principal. Algunos locales tienen un código como origen y otro como cliente: MUNOZ/MUNOD, RUTA9D2/R9D, BUSTOSD/BUSTD, CDF/CFD, 9DEJU2/9DEJU.
- **Lo que manda Polo 52 entra a la base de MITO con ORIGDEST `DEMO`** (que también usan otros orígenes): sirve para encontrar lo que salió de Polo 52, nunca para marcar «entrada sin salida».
- **La base de MITO recibe copia de remitos que iban a otros locales**: si el número salió del origen hacia otro destino, no es «entrada sin salida». Las salidas se leen desde 15 días antes del período solo para cruzar lo que llega tarde (Polo 52 → MITO llega hasta 8 días después).
- Esperas: «no llegó a la base» y «entrada sin salida» recién después de 6 h (las réplicas y el principal se atrasan; ej. Walmart sale del principal); «sin aceptar» después de 48 h. Si la base del destino no se pudo leer, sus remitos no se marcan.
- Prueba del 04/12 (19/11 al 04/12): 3.712 remitos, 3.241 bien; 471 con diferencia (33 no llegaron a la base, 396 sin aceptar +2 días, 26 faltantes, 6 de más, 10 sin salida); ~10 s, ~220 KB.
- Probar en local: copia del Puente (`puente-copia`, :3199) + `mock-remitos-locales` (:4183) + `hub-mito-dev`. Ojo: si existe `vite.config.js` (lo genera `tsc` del build), Vite lee ese y no el `.ts`: regenerarlo con `npx tsc -p tsconfig.node.json`.
- **Hay que reiniciar el Puente** para que tome la acción nueva (si no, la pantalla dice «hay que reiniciarlo»).

## Filtros de selección múltiple (11/12/2026)
- **Origen, Destino y Estado** usan `MultiselectFiltro` (se elige uno o varios; vacío = todos). Las tarjetas de estado también suman o sacan su estado (se pueden marcar varias); «Con diferencia»/«Remitos» limpia el estado. La solapa **Por local destino** respeta también el filtro de estado. Al apagar «Ver todo» se sacan «Llegó bien» y «Recién salidos» del filtro.
