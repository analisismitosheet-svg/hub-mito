/*
 * COMPRAS > LISTADO DE ARTÍCULOS: lo que no está en la memoria de Análisis ventas.
 * Solo lectura, en el principal (M1T0O1\ZOOLOGIC). El puente lo guarda 1 hora.
 *
 * Resultados (por posición: no cambiarlos de lugar):
 *   1) artículos: descripción adicional, precio público (LISTA1 Contado de INDOD vía DWH) y PUBLICADO (web)
 *   2) precio outlet vigente: lista OUTLET («OUTLET - GPAZ») de DRAGONFISH_GRALPAZ (igual que /precios)
 *   3) ingresos a la empresa desde el 1/1 de hace dos años: remitos de compra de INDOD y POLO52 (REMCOMPRA por FALTAFW,
 *      igual que DWH.vw_DIM_REMITOS_COMPRA_COMPLETO del PBI; POLO52 recibía las compras hasta el 09/01/2026) más la
 *      entrada desde FABRICA a MITO (marcas propias, MSTOCK DIRMOV = 1, que el PBI no tenía): fecha del último y total
 *   4) unidades pedidas este año: pedidos de compra de INDOD (PEDCOMPRA) no anulados con fecha >= 1/1
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

-- 1) artículos
SELECT LTRIM(RTRIM(a.ID_ART)) AS art,
       LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(a.ARTICULO_ADICIONAL)), ''), a.ARTICULO))) AS nom,
       CAST(a.PRECIO_PUBLICO AS float) AS precio,
       CAST(CASE WHEN a.PUBLICADO = 1 THEN 1 ELSE 0 END AS int) AS publ
  FROM DWH.dbo.vw_DIM_ARTICULO a
 WHERE CHARINDEX(' ', RTRIM(a.ID_ART)) = 0;

-- 2) precio outlet vigente hoy
SELECT art, precio
  FROM (
    SELECT LTRIM(RTRIM(ARTICULO)) AS art, CAST(PDIRECTO AS float) AS precio,
           ROW_NUMBER() OVER (PARTITION BY LTRIM(RTRIM(ARTICULO)) ORDER BY FECHAVIG DESC, HMODIFW DESC) AS rn
      FROM DRAGONFISH_GRALPAZ.ZooLogic.PRECIOAR
     WHERE LTRIM(RTRIM(LISTAPRE)) = 'OUTLET' AND FECHAVIG <= GETDATE()
       AND LTRIM(RTRIM(ISNULL(ARTICULO, ''))) <> ''
  ) x
 WHERE rn = 1 AND precio > 0;

-- 3) ingresos: fecha del último y total ingresado desde el 1/1 de hace dos años (DIAS, CUANTO y ULTIMO INGRESO del PBI)
DECLARE @desde_ing date = DATEFROMPARTS(YEAR(GETDATE()) - 2, 1, 1);
WITH ing AS (
  SELECT LTRIM(RTRIM(d.FART)) AS art, CAST(c.FALTAFW AS date) AS dia, CAST(d.FCANT AS float) AS cant
    FROM DRAGONFISH_INDOD.ZooLogic.REMCOMPRA c
    JOIN DRAGONFISH_INDOD.ZooLogic.REMCOMPRADET d ON d.CODIGO = c.CODIGO
   WHERE ISNULL(c.ANULADO, 0) = 0 AND c.FALTAFW >= @desde_ing
  UNION ALL
  SELECT LTRIM(RTRIM(d.FART)), CAST(c.FALTAFW AS date), CAST(d.FCANT AS float)
    FROM DRAGONFISH_POLO52.ZooLogic.REMCOMPRA c
    JOIN DRAGONFISH_POLO52.ZooLogic.REMCOMPRADET d ON d.CODIGO = c.CODIGO
   WHERE ISNULL(c.ANULADO, 0) = 0 AND c.FALTAFW >= @desde_ing
  UNION ALL
  SELECT LTRIM(RTRIM(d.MART)), CAST(m.FECHA AS date), CAST(d.CANTI AS float)
    FROM DRAGONFISH_MITO.ZooLogic.MSTOCK m
    JOIN DRAGONFISH_MITO.ZooLogic.DETMSTOCK d ON d.NUMR = m.CODIGO
   WHERE LTRIM(RTRIM(m.ORIGDEST)) = 'FABRICA' AND m.DIRMOV = 1 AND m.FECHA >= @desde_ing
)
SELECT art, CONVERT(varchar(10), MAX(dia), 23) AS dia, SUM(cant) AS cant
  FROM ing
 WHERE art <> ''
 GROUP BY art
HAVING SUM(cant) > 0;

-- 4) pedidos de compra de este año
SELECT LTRIM(RTRIM(d.FART)) AS art, SUM(CAST(d.FCANT AS float)) AS cant
  FROM DRAGONFISH_INDOD.ZooLogic.PEDCOMPRA c
  JOIN DRAGONFISH_INDOD.ZooLogic.PEDCOMPRADET d ON d.CODIGO = c.CODIGO
 WHERE ISNULL(c.ANULADO, 0) = 0 AND c.FFCH >= DATEFROMPARTS(YEAR(GETDATE()), 1, 1)
   AND LTRIM(RTRIM(ISNULL(d.FART, ''))) <> ''
 GROUP BY LTRIM(RTRIM(d.FART));
