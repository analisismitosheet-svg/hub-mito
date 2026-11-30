/*
 * INGRESOS QUE VUELAN (hub: Compras > Planificación, solapa «Ingresos que vuelan»). SOLO LECTURA.
 *
 * Fecha de ingreso = cuando el LOCAL ACEPTA la mercadería (regla del usuario, 30/11/2026). Al aceptar,
 * la base del local anota un movimiento de stock de entrada (MSTOCK, DIRMOV = 1) con el usuario del
 * local; se toma solo el que tiene su transferencia (MTRANS DIRMOV = 1, mismo ORIGDEST + REMITO), así
 * quedan afuera los ajustes. MTRANS solo no sirve: la importa «KINO» cuando sale el remito, días antes
 * de que llegue. Ver docs/mapa/Ingresos de mercadería.md.
 *
 * Parámetros: @dias (ventana: aceptaciones de los últimos @dias días), @previo (días antes de la ventana
 * en que se mira si el artículo ya había entrado), @bases (separadas por coma, solo bases de locales).
 *
 * Resultados:
 *   1) ingresos: Tienda, art, col, tal, primer (primera aceptación del artículo en la ventana, en esa base),
 *                cant (todo lo aceptado desde ese momento); solo artículos que NO habían entrado a esa base
 *                en los @previo días anteriores a la ventana
 *   2) stock   : Tienda, art, tal, hoy (COMB de hoy) de los artículos del 1)
 *   3) movs    : Tienda, art, dia, delta (cambio neto de stock del día, de ADT_COMB) desde la primera
 *                aceptación: con el stock de hoy se reconstruye el stock de cada día (días con stock)
 *   4) bases   : base, ok, error
 *   5) viejos  : art que sí habían entrado a alguna base en esos @previo días (no son ingresos nuevos en la
 *                cadena: el puente los saca aunque en otro local sean nuevos)
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @desde date = DATEADD(day, -@dias, CONVERT(date, GETDATE()));
DECLARE @antes date = DATEADD(day, -@previo, @desde);

CREATE TABLE #i (Tienda sysname NOT NULL, art varchar(30) NOT NULL, col varchar(10) NOT NULL, tal varchar(10) NOT NULL,
                 primer datetime NOT NULL, cant int NOT NULL, prev bit NOT NULL);
CREATE TABLE #s (Tienda sysname NOT NULL, art varchar(30) NOT NULL, tal varchar(10) NOT NULL, hoy int NOT NULL);
CREATE TABLE #m (Tienda sysname NOT NULL, art varchar(30) NOT NULL, dia char(10) NOT NULL, delta int NOT NULL);
CREATE TABLE #b (base sysname NOT NULL, ok bit NOT NULL, error nvarchar(400) NULL);

DECLARE @db sysname, @sql nvarchar(max);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT d.name
      FROM sys.databases d
      JOIN (SELECT LTRIM(RTRIM(value)) AS name FROM STRING_SPLIT(@bases, ',')) p ON p.name = d.name
     WHERE d.state_desc = 'ONLINE';
OPEN c;
FETCH NEXT FROM c INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = N'
;WITH ent AS (
    SELECT m.CODIGO, CAST(m.FALTAFW AS datetime) + CAST(ISNULL(m.HALTAFW, ''00:00:00'') AS datetime) AS cuando
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.MSTOCK m
     WHERE m.DIRMOV = 1 AND ISNULL(m.ANULADO, 0) = 0 AND m.FECHA >= @antes AND m.REMITO <> ''''
       AND EXISTS (SELECT 1 FROM ' + QUOTENAME(@db) + N'.ZooLogic.MTRANS t
                    WHERE t.DIRMOV = 1 AND t.REMITO = m.REMITO AND t.ORIGDEST = m.ORIGDEST)
), lin AS (
    SELECT LTRIM(RTRIM(d.MART)) AS art, LEFT(LTRIM(RTRIM(ISNULL(d.CCOLOR, ''''))), 10) AS col,
           LEFT(LTRIM(RTRIM(ISNULL(d.TALLE, ''''))), 10) AS tal, CAST(d.CANTI AS int) AS cant, e.cuando
      FROM ent e
      JOIN ' + QUOTENAME(@db) + N'.ZooLogic.DETMSTOCK d ON d.NUMR = e.CODIGO
     WHERE d.CANTI > 0
), art AS (
    SELECT art,
           MIN(CASE WHEN cuando >= @desde THEN cuando END) AS primer,
           MAX(CASE WHEN cuando < @desde THEN 1 ELSE 0 END) AS prev
      FROM lin GROUP BY art
)
INSERT INTO #i (Tienda, art, col, tal, primer, cant, prev)
SELECT @tienda, l.art, l.col, l.tal, a.primer, SUM(l.cant), a.prev
  FROM lin l JOIN art a ON a.art = l.art
 WHERE a.primer IS NOT NULL AND l.cuando >= a.primer AND l.art <> ''''
 GROUP BY l.art, l.col, l.tal, a.primer, a.prev;

INSERT INTO #s (Tienda, art, tal, hoy)
SELECT @tienda, LTRIM(RTRIM(c.COART)), LTRIM(RTRIM(c.TALLE)), SUM(CAST(c.COCANT AS int))
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMB c
 WHERE c.COCANT <> 0 AND EXISTS (SELECT 1 FROM #i i WHERE i.Tienda = @tienda AND i.prev = 0 AND i.art = LTRIM(RTRIM(c.COART)))
 GROUP BY LTRIM(RTRIM(c.COART)), LTRIM(RTRIM(c.TALLE));

INSERT INTO #m (Tienda, art, dia, delta)
SELECT @tienda, LTRIM(RTRIM(a.COART)), CONVERT(char(10), a.ADT_FECHA, 120), SUM(CAST(a.COCANT AS int))
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB a
 WHERE a.ADT_FECHA >= @desde AND a.COCANT <> 0
   AND EXISTS (SELECT 1 FROM #i i WHERE i.Tienda = @tienda AND i.prev = 0 AND i.art = LTRIM(RTRIM(a.COART)))
 GROUP BY LTRIM(RTRIM(a.COART)), CONVERT(char(10), a.ADT_FECHA, 120);';
    BEGIN TRY
        EXEC sp_executesql @sql, N'@tienda sysname, @desde date, @antes date', @tienda = @db, @desde = @desde, @antes = @antes;
        INSERT INTO #b (base, ok) VALUES (@db, 1);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

SELECT Tienda, art, col, tal, CONVERT(char(19), primer, 120) AS primer, cant FROM #i WHERE prev = 0;
SELECT Tienda, art, tal, hoy FROM #s;
SELECT Tienda, art, dia, delta FROM #m;
SELECT base, ok, error FROM #b;
SELECT DISTINCT art FROM #i WHERE prev = 1;

DROP TABLE #i;
DROP TABLE #s;
DROP TABLE #m;
DROP TABLE #b;
