# Remitos entre locales (área Stock, en maqueta)

Área nueva **Stock** con la app «Remitos entre locales»: ¿llegó a la base del destino y lo aceptó el local? **En el hub (04/12/2026)**: área `stock` en `src/config/areas.ts` con la tarjeta `stock-remitos` → `/stock/remitos` (por ahora `ComingSoon`, permiso `stock.remitos.view`). La ven el admin y el rol **`stock`** (`sql/rol_stock.sql`, aplicado: `area_stock.view` + `stock.remitos.view`; asignado a Lucas). El acceso directo **Control de Locales** suma el área `stock` en `areaIds`, así lo ve el rol stock. Maqueta: `mockups/stock-control-remitos.html` (estados No llegó a la base / Sin aceptar +2 días / Faltante / De más / Entrada sin salida; solapas Por remito y Por local destino; filtro 7/15/30 días o Desde/Hasta).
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
