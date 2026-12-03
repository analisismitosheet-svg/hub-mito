/*
 * REPARTO MANUAL (Reposiciones / Transferencias > Reparto manual) — opciones de los filtros del paso 1.
 * Solo lectura. Una fila por opción: k = filtro, cod = valor, nom = nombre para mostrar.
 * Las mismas dimensiones que el tablero de Power BI (proveedor, material, temporada, año, línea,
 * familia, género por código de grupo (regla del tablero de locales), grupo) + nombres de color. Tarda ~2 s; el puente la guarda 1 hora.
 */
SET NOCOUNT ON;

IF OBJECT_ID('tempdb..#a') IS NOT NULL DROP TABLE #a;
SELECT LTRIM(RTRIM(a.ID_ART))       AS ID_ART,
       LTRIM(RTRIM(a.ID_PROV))      AS ID_PROV,
       LTRIM(RTRIM(a.ID_MATERIAL))  AS ID_MATERIAL,
       LTRIM(RTRIM(a.ID_TEMPORADA)) AS ID_TEMPORADA,
       CAST(a.[AÑO] AS int)         AS ANIO,
       LTRIM(RTRIM(a.ID_LINEA))     AS ID_LINEA,
       LTRIM(RTRIM(a.ID_FLIA))      AS ID_FLIA,
       UPPER(LTRIM(RTRIM(a.ID_GRUPO))) AS ID_GRUPO
  INTO #a
  FROM DWH.dbo.vw_DIM_ARTICULO a
 WHERE CHARINDEX(' ', RTRIM(a.ID_ART)) = 0;

SELECT 'prov' AS k, x.ID_PROV AS cod, MAX(LTRIM(RTRIM(p.PROVEEDOR))) AS nom
  FROM #a x LEFT JOIN DWH.dbo.vw_DIM_PROVEEDOR p ON LTRIM(RTRIM(p.ID_PROV)) = x.ID_PROV
 WHERE x.ID_PROV <> '' GROUP BY x.ID_PROV
UNION ALL
SELECT 'mat', x.ID_MATERIAL, MAX(LTRIM(RTRIM(m.MATERIAL)))
  FROM #a x LEFT JOIN DWH.dbo.vw_DIM_MATERIAL m ON LTRIM(RTRIM(m.ID_MATERIAL)) = x.ID_MATERIAL
 WHERE x.ID_MATERIAL <> '' GROUP BY x.ID_MATERIAL
UNION ALL
SELECT DISTINCT 'temp', x.ID_TEMPORADA, NULL FROM #a x WHERE x.ID_TEMPORADA <> ''
UNION ALL
SELECT DISTINCT 'anio', CAST(x.ANIO AS varchar(10)), NULL FROM #a x WHERE x.ANIO IS NOT NULL AND x.ANIO > 0
UNION ALL
SELECT 'linea', x.ID_LINEA, MAX(LTRIM(RTRIM(t.DESCRIP)))
  FROM #a x LEFT JOIN DRAGONFISH_MITO.ZooLogic.LINEA t ON RTRIM(t.COD) = x.ID_LINEA
 WHERE x.ID_LINEA <> '' GROUP BY x.ID_LINEA
UNION ALL
SELECT 'flia', x.ID_FLIA, MAX(LTRIM(RTRIM(t.DESCRIP)))
  FROM #a x LEFT JOIN DRAGONFISH_MITO.ZooLogic.FAMILIA t ON RTRIM(t.COD) = x.ID_FLIA
 WHERE x.ID_FLIA <> '' GROUP BY x.ID_FLIA
UNION ALL
SELECT 'grupo', x.ID_GRUPO, MAX(LTRIM(RTRIM(t.DESCRIP)))
  FROM #a x LEFT JOIN DRAGONFISH_MITO.ZooLogic.GRUPO t ON UPPER(RTRIM(t.COD)) = x.ID_GRUPO
 WHERE x.ID_GRUPO <> '' GROUP BY x.ID_GRUPO
UNION ALL
-- Género = regla del tablero de locales (D:\pbi a html\pwa-locales\src\filtros.js, generoSql) sobre el código
-- de grupo: mira el COMIENZO del código (0/9 adelante = neoprene/nieve se saltean): NA, M, H, N, B;
-- BIG = X + número o H...X; accesorios U... con la letra en cualquier lado; el resto UNISEX.
-- Desde el 30/11/2026 (antes era ART.CATEARTI de Dragon). Si cambia allá, cambiarla acá en los 4 .sql.
SELECT DISTINCT 'gen', CASE
         WHEN x.ID_GRUPO LIKE 'X[0-9]%' OR x.ID_GRUPO LIKE 'H[0-9]%X' THEN 'BIG'
         WHEN x.ID_GRUPO LIKE 'U[0-9]%' THEN CASE
           WHEN CHARINDEX('NA', x.ID_GRUPO) > 0 THEN 'NENA'
           WHEN CHARINDEX('M', x.ID_GRUPO) > 0 THEN 'MUJER'
           WHEN CHARINDEX('H', x.ID_GRUPO) > 0 THEN 'HOMBRE'
           WHEN CHARINDEX('N', x.ID_GRUPO) > 0 THEN N'NIÑO'
           WHEN CHARINDEX('B', x.ID_GRUPO) > 0 THEN 'BEBE'
           ELSE 'UNISEX' END
         WHEN x.ID_GRUPO LIKE 'NA[0-9]%' OR x.ID_GRUPO LIKE '[09]NA[0-9]%' THEN 'NENA'
         WHEN x.ID_GRUPO LIKE 'M[0-9]%' OR x.ID_GRUPO LIKE '[09]M[0-9]%' THEN 'MUJER'
         WHEN x.ID_GRUPO LIKE 'H[0-9]%' OR x.ID_GRUPO LIKE '[09]H[0-9]%' THEN 'HOMBRE'
         WHEN x.ID_GRUPO LIKE 'N[0-9]%' OR x.ID_GRUPO LIKE '[09]N[0-9]%' THEN N'NIÑO'
         WHEN x.ID_GRUPO LIKE 'B[0-9]%' OR x.ID_GRUPO LIKE '[09]B[0-9]%' THEN 'BEBE'
         ELSE 'UNISEX' END, NULL
  FROM #a x WHERE x.ID_GRUPO <> ''
UNION ALL
-- Colores: solo el nombre, para mostrar «04 AZUL» en el desplegable Color de la grilla (no es un filtro del paso 1)
SELECT 'color', RTRIM(c.COLCOD), MAX(LTRIM(RTRIM(c.COLDES)))
  FROM [DRAGONFISH_INDOD].[ZooLogic].[COL] c
 WHERE RTRIM(c.COLCOD) <> '' GROUP BY RTRIM(c.COLCOD);

DROP TABLE #a;
