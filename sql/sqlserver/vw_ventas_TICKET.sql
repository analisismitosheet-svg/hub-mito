-- ============================================================
-- VISTAS_CONSOLIDADAS.dbo.vw_ventas_TICKET  (SQL Server de DESKTOP-OA4GU6I)
-- Tickets de venta por local y dia: para cruzar con el contador de camaras
-- (ContadorClientes.tsx / TasaConversion.tsx), via config_app 'contador_vista_ventas'.
--
-- Lee las bases DRAGONFISH_* que el Replicador copia a ESTA PC (desde que estan
-- replicadas localmente salen de aca, que es lo que las mantiene al dia). Desde el
-- 30/11/2026 RUTA9D2 tambien (antes salia del servidor principal con OPENQUERY).
-- Cada base aporta su COMPROBANTEV (cabecera; 1 fila = 1 comprobante, NO se une
-- COMPROBANTEVDET porque infla las filas).
--
-- Mapa de locales (el codigo debe coincidir con el de las camaras y la tabla `locales`):
--   DRAGONFISH_MUNOZ   -> MUNOZ
--   DRAGONFISH_VCPD    -> VCPD
--   DRAGONFISH_NVOCED2 -> NVOCED    (las camaras usan NVOCED, NO NVOCED2)
--   DRAGONFISH_9DEJUL2 -> 9DEJULIO  (la vieja DRAGONFISH_9DEJULIO termino el 2025-08-28)
--   DRAGONFISH_ESPINOD -> ESPINOD
--   DRAGONFISH_RIVERAD -> RIVERAD   (sumado 2026-10-30; replicada aca desde el 23/10)
--   DRAGONFISH_RUTA9D2 -> RUTA9D2   (de la replica desde el 30/11/2026)
--   [MITO] DRAGONFISH_CFRA -> CFRA  (sin replica: servidor principal, desde 01/12/2026)
-- DRAGONFISH_CFU es una FRANQUICIA (CF Ushuaia): no va nunca en ventas/conversion.
--
-- Criterio (2026-11-02, igual que Objetivos / ventas_locales_dia de sync-ventas-locales.js):
--   * Comprobantes TICKET%, FACTURA% y NOTADECREDITO% no anulados (sin remitos). Desde el
--     07/12/2026 FACTURA% / NOTADECREDITO% incluyen las MANUALES (FACTURA B 0065-…, sin
--     ELECTRONICA): se hacen cuando no anda el fiscal (9 de Julio 26/05/2026: 24 manuales y
--     ningun ticket) y Flexxus las asienta como venta. Antes solo *ELECTRONICA% y el hub
--     quedaba por debajo de Flexxus (9 de Julio 2026: $ 3.778.115 sin IVA en 8 dias).
--     En 9 de Julio NO entra el punto de venta 39 (es la WEB, local aparte).
--   * TICKETS = cantidad de TICKETFACTURA + FACTURA% (ventas reales).
--   * TOTAL   = suma de FTOTAL x SIGNOMOV: las notas de credito vienen con FTOTAL POSITIVO
--               y SIGNOMOV = -1, asi restan. Hasta el 02/11 se sumaba FTOTAL a secas y las
--               TICKETNOTADECREDITO se SUMABAN (Espinosa 31/10: $9.775.823 en vez de
--               $10.284.317,85 de Objetivos: +2 NC $207.796 sumadas, -3 facturas A $924.087).
--   * Ventana de 180 dias: la vista se lee completa desde el navegador (tope de 5000
--     filas de /api/sql) y el tablero solo compara hasta ~30 dias atras.
--
-- RUTA 9 (2026-10-22): entra por el servidor principal con OPENQUERY([MITO]), NO por la
-- base de esta PC: DRAGONFISH_RUTA9D2 ya esta creada aca pero el Replicador no la pudo
-- copiar (quedo en 6 tablas, sin COMPROBANTEV) porque no entra al SQL de la sucursal:
-- "Login failed for user 'admin'" contra 100.123.164.106\ZOOLOGIC (fuente "RUTA 9" en
-- C:\ReplicadorSQL\config.json; se ve en Sistemas > Replicas). Al aplicarlo, esa base del
-- principal traia ventas del mismo dia, asi que la conversion de Ruta 9 sale al dia; de
-- todos modos depende de cada cuanto el principal recibe la sucursal, asi que si se ve
-- atrasada, mirar ahi. Cuando el Replicador copie bien, cambiar ese bloque por la lectura
-- local (igual que los otros). -> HECHO el 30/11/2026: la replica ya copia todo (35.583
-- comprobantes desde 12/2024, igual que el principal) y Ruta 9 se lee de aca.
--
-- 9 DE JULIO (2026-11-14): la replica DRAGONFISH_9DEJUL2 se trabo el 13/11 a las 19:18 y la
-- conversion quedo en 0 mientras el principal ya tenia 99 comprobantes del dia. Desde entonces,
-- para los ultimos 7 dias, se compara cuantos comprobantes tiene cada lado: el dia en que el
-- principal tiene mas, sale entero del principal (OPENQUERY [MITO]); si no, de la replica.
-- Si el linked server MITO no responde, la vista entera falla (igual que con Ruta 9).
--
-- Aplicar:  node scripts/sql.mjs --alias DESKTOP-OA4GU6I -f sql/sqlserver/vw_ventas_TICKET.sql
-- ============================================================
USE VISTAS_CONSOLIDADAS;
GO
CREATE OR ALTER VIEW dbo.vw_ventas_TICKET AS
WITH
-- 9 de Julio en el servidor principal, ultimos 7 dias (mismo filtro que la replica)
J9_PRINCIPAL AS (
  SELECT CAST(Q.FECHA AS date) AS FECHA, Q.HALTAFW, Q.FHORA, Q.DESCFW, Q.FTOTAL, Q.SIGNOMOV
  FROM OPENQUERY([MITO], '
    SELECT CAST(C.FFCH AS date) AS FECHA, C.HALTAFW, C.FHORA, C.DESCFW, C.FTOTAL, C.SIGNOMOV
    FROM DRAGONFISH_9DEJUL2.ZooLogic.COMPROBANTEV AS C
    WHERE C.ANULADO = 0 AND C.FPTOVEN <> 39
      AND (C.DESCFW LIKE ''TICKET%'' OR C.DESCFW LIKE ''FACTURA%'' OR C.DESCFW LIKE ''NOTADECREDITO%'')
      AND C.FFCH >= DATEADD(day, -7, CONVERT(date, GETDATE()))
  ') AS Q
),
-- Dias en que el principal tiene MAS comprobantes que la replica = la replica no esta al dia
J9_ATRASADOS AS (
  SELECT P.FECHA
  FROM (SELECT FECHA, COUNT(*) AS N FROM J9_PRINCIPAL GROUP BY FECHA) AS P
  LEFT JOIN (
    SELECT CAST(C.FFCH AS date) AS FECHA, COUNT(*) AS N
    FROM DRAGONFISH_9DEJUL2.ZooLogic.COMPROBANTEV AS C
    WHERE C.ANULADO = 0 AND C.FPTOVEN <> 39 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%')
      AND C.FFCH >= DATEADD(day, -7, CONVERT(date, GETDATE()))
    GROUP BY CAST(C.FFCH AS date)
  ) AS R ON R.FECHA = P.FECHA
  WHERE P.N > ISNULL(R.N, 0)
)
SELECT
  CAST(T.LOCAL AS varchar(20)) COLLATE DATABASE_DEFAULT                            AS LOCAL,
  CAST(CONVERT(varchar(10), T.FECHA, 23) AS varchar(10)) COLLATE DATABASE_DEFAULT  AS FECHA,  -- 'yyyy-mm-dd'
  CASE WHEN T.FECHA >= DATEADD(day, -7, CONVERT(date, GETDATE())) THEN T.HORA END  AS HORA,   -- 0..23 en últimos 7 días, NULL antes
  CAST(COUNT_BIG(CASE WHEN T.DESCFW LIKE 'TICKETFACTURA%' OR T.DESCFW LIKE 'FACTURA%' THEN 1 END) AS bigint)   AS TICKETS,
  CAST(SUM(T.NETO) AS decimal(15,2))                                               AS TOTAL
FROM (
  SELECT 'MUNOZ' AS LOCAL, CAST(C.FFCH AS date) AS FECHA,
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int) AS HORA,
         C.DESCFW COLLATE DATABASE_DEFAULT AS DESCFW, C.FTOTAL * C.SIGNOMOV AS NETO
  FROM DRAGONFISH_MUNOZ.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  SELECT 'VCPD', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_VCPD.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  SELECT 'NVOCED', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_NVOCED2.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  -- 9 de Julio: de la replica, salvo los dias que esten ATRASADOS (ver J9_PRINCIPAL / J9_ATRASADOS
  -- arriba): esos salen del servidor principal.
  SELECT '9DEJULIO', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_9DEJUL2.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND C.FPTOVEN <> 39 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))
    AND NOT EXISTS (SELECT 1 FROM J9_ATRASADOS A WHERE A.FECHA = CAST(C.FFCH AS date))

  UNION ALL

  SELECT '9DEJULIO', P.FECHA,
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(P.HALTAFW)), ''), P.FHORA)), 2) AS int),
         P.DESCFW COLLATE DATABASE_DEFAULT, P.FTOTAL * P.SIGNOMOV
  FROM J9_PRINCIPAL AS P
  WHERE EXISTS (SELECT 1 FROM J9_ATRASADOS A WHERE A.FECHA = P.FECHA)

  UNION ALL

  SELECT 'ESPINOD', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_ESPINOD.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  SELECT 'RIVERAD', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_RIVERAD.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  -- Ruta 9: de la replica desde el 30/11/2026 (ver la nota RUTA 9 arriba)
  SELECT 'RUTA9D2', CAST(C.FFCH AS date),
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(C.HALTAFW)), ''), C.FHORA)), 2) AS int),
         C.DESCFW COLLATE DATABASE_DEFAULT, C.FTOTAL * C.SIGNOMOV
  FROM DRAGONFISH_RUTA9D2.ZooLogic.COMPROBANTEV AS C
  WHERE C.ANULADO = 0 AND (C.DESCFW LIKE 'TICKET%' OR C.DESCFW LIKE 'FACTURA%' OR C.DESCFW LIKE 'NOTADECREDITO%') AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))

  UNION ALL

  -- CF Paseo Rivera (2026-12-01): sin replica en esta PC, sale del servidor principal.
  -- Cuando el Replicador copie DRAGONFISH_CFRA aca, pasarlo a lectura local como los demas.
  SELECT 'CFRA', Q.FECHA,
         TRY_CAST(LEFT(LTRIM(COALESCE(NULLIF(LTRIM(RTRIM(Q.HALTAFW)), ''), Q.FHORA)), 2) AS int),
         Q.DESCFW COLLATE DATABASE_DEFAULT, Q.FTOTAL * Q.SIGNOMOV
  FROM OPENQUERY([MITO], '
    SELECT CAST(C.FFCH AS date) AS FECHA, C.HALTAFW, C.FHORA, C.DESCFW, C.FTOTAL, C.SIGNOMOV
    FROM DRAGONFISH_CFRA.ZooLogic.COMPROBANTEV AS C
    WHERE C.ANULADO = 0
      AND (C.DESCFW LIKE ''TICKET%'' OR C.DESCFW LIKE ''FACTURA%'' OR C.DESCFW LIKE ''NOTADECREDITO%'')
      AND C.FFCH >= DATEADD(day, -180, CONVERT(date, GETDATE()))
  ') AS Q
) AS T
GROUP BY T.LOCAL, T.FECHA, CASE WHEN T.FECHA >= DATEADD(day, -7, CONVERT(date, GETDATE())) THEN T.HORA END;
GO
