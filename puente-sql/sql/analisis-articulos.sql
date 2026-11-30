/*
 * ANÁLISIS VENTAS: maestro de artículos con las tipificaciones del Reparto manual
 * (proveedor, material, temporada, año, línea, familia, género, grupo).
 * Mismo origen que sql/reparto-foto.sql (DWH.dbo.vw_DIM_ARTICULO; género por código de grupo, regla del tablero).
 * Solo lectura, ~4 s. El puente lo guarda 6 horas (y en D:\memoria ia para los reinicios).
 *
 * Resultados (por posición: no cambiarlos de lugar):
 *   1) artículos con sus tipificaciones
 *   2) colores: código y nombre (tabla COL de MITO e INDOD)                     — desde el 30/11/2026
 *   3) costo por artículo: lista «Compra» (LISTA0) de INDOD, el más nuevo        — desde el 30/11/2026
 *      (mismo criterio que sql/stock-valorizado.sql; valoriza el «Stock a una fecha»)
 */
SET NOCOUNT ON;

IF OBJECT_ID('tempdb..#m') IS NOT NULL DROP TABLE #m;
SELECT LTRIM(RTRIM(a.ID_ART))                AS ID_ART,
       LTRIM(RTRIM(a.ARTICULO))              AS ARTICULO,
       UPPER(LTRIM(RTRIM(a.ID_PROV)))        AS ID_PROV,
       UPPER(LTRIM(RTRIM(a.ID_GRUPO)))       AS ID_GRUPO,
       UPPER(LTRIM(RTRIM(a.ID_FLIA)))        AS ID_FLIA,
       UPPER(LTRIM(RTRIM(a.ID_LINEA)))       AS ID_LINEA,
       UPPER(LTRIM(RTRIM(a.ID_MATERIAL)))    AS ID_MATERIAL,
       UPPER(LTRIM(RTRIM(a.ID_TEMPORADA)))   AS ID_TEMPORADA,
       CAST(CAST(a.[AÑO] AS int) AS varchar(10)) AS ANIO
  INTO #m
  FROM DWH.dbo.vw_DIM_ARTICULO a
 WHERE CHARINDEX(' ', RTRIM(a.ID_ART)) = 0;

-- Género = regla del tablero de locales (D:\pbi a html\pwa-locales\src\filtros.js, generoSql) sobre el código
-- de grupo: mira el COMIENZO del código (0/9 adelante = neoprene/nieve se saltean): NA, M, H, N, B;
-- BIG = X + número o H...X; accesorios U... con la letra en cualquier lado; el resto UNISEX.
-- Desde el 30/11/2026 (antes era ART.CATEARTI de Dragon). Si cambia allá, cambiarla acá en los 4 .sql.
SELECT m.*, CASE
         WHEN m.ID_GRUPO LIKE 'X[0-9]%' OR m.ID_GRUPO LIKE 'H[0-9]%X' THEN 'BIG'
         WHEN m.ID_GRUPO LIKE 'U[0-9]%' THEN CASE
           WHEN CHARINDEX('NA', m.ID_GRUPO) > 0 THEN 'NENA'
           WHEN CHARINDEX('M', m.ID_GRUPO) > 0 THEN 'MUJER'
           WHEN CHARINDEX('H', m.ID_GRUPO) > 0 THEN 'HOMBRE'
           WHEN CHARINDEX('N', m.ID_GRUPO) > 0 THEN N'NIÑO'
           WHEN CHARINDEX('B', m.ID_GRUPO) > 0 THEN 'BEBE'
           ELSE 'UNISEX' END
         WHEN m.ID_GRUPO LIKE 'NA[0-9]%' OR m.ID_GRUPO LIKE '[09]NA[0-9]%' THEN 'NENA'
         WHEN m.ID_GRUPO LIKE 'M[0-9]%' OR m.ID_GRUPO LIKE '[09]M[0-9]%' THEN 'MUJER'
         WHEN m.ID_GRUPO LIKE 'H[0-9]%' OR m.ID_GRUPO LIKE '[09]H[0-9]%' THEN 'HOMBRE'
         WHEN m.ID_GRUPO LIKE 'N[0-9]%' OR m.ID_GRUPO LIKE '[09]N[0-9]%' THEN N'NIÑO'
         WHEN m.ID_GRUPO LIKE 'B[0-9]%' OR m.ID_GRUPO LIKE '[09]B[0-9]%' THEN 'BEBE'
         ELSE 'UNISEX' END AS GEN
  FROM #m m;

DROP TABLE #m;

-- 2) colores
SELECT col, MAX(nom) AS nom
  FROM (
    SELECT LTRIM(RTRIM(COLCOD)) AS col, LTRIM(RTRIM(COLDES)) AS nom FROM DRAGONFISH_MITO.ZooLogic.COL
    UNION ALL
    SELECT LTRIM(RTRIM(COLCOD)), LTRIM(RTRIM(COLDES)) FROM DRAGONFISH_INDOD.ZooLogic.COL
  ) x
 WHERE col <> '' AND nom <> ''
 GROUP BY col;

-- 3) costo por artículo
SELECT art, costo
  FROM (
    SELECT LTRIM(RTRIM(ARTICULO)) AS art, CAST(PDIRECTO AS float) AS costo,
           ROW_NUMBER() OVER (PARTITION BY LTRIM(RTRIM(ARTICULO)) ORDER BY FECHAVIG DESC, HMODIFW DESC) AS rn
      FROM DRAGONFISH_INDOD.ZooLogic.PRECIOAR
     WHERE LTRIM(RTRIM(LISTAPRE)) = 'LISTA0'
       AND LTRIM(RTRIM(ISNULL(ARTICULO, ''))) <> ''
  ) x
 WHERE rn = 1 AND costo > 0;
