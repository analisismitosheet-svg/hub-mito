/*
 * STOCK POR TALLE AL CIERRE DE CADA MES Y SEMANA (hub: Compras > Análisis unidades, cuadro «Talles»). SOLO LECTURA.
 * Igual que stock-cierres.sql pero agrupado también por talle (y desde 13 meses atrás, no desde 2024).
 *
 * Misma idea que stock-fecha.sql (stock al cierre de un día = stock de hoy − lo que se movió después, según
 * la auditoría ZooLogic.ADT_COMB), pero para muchas fechas de una sola pasada: los movimientos desde @desde
 * vienen sumados por artículo y por «tramo». Un tramo empieza el lunes de la semana o el 1 del mes (el más
 * nuevo de los dos), así cada tramo cae entero dentro de una semana y de un mes:
 *   stock al cierre de D = hoy − Σ movimientos de los tramos que empiezan después de D
 * sirve tanto para el último día de cada mes como para cada domingo.
 *
 * Parámetros: @desde ('YYYY-MM-DD'), @bases (una o varias, separadas por coma).
 * Resultados:
 *   1) renglones: Tienda, art, tal, b ('' = stock de hoy; si no, inicio del tramo 'YYYY-MM-DD'), q (unidades con signo)
 *   2) bases    : base, ok, error, desde (primer movimiento de la auditoría, solo si es posterior a @desde)
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @d date = CONVERT(date, @desde, 23);

CREATE TABLE #r (Tienda sysname NOT NULL, art varchar(30) NOT NULL, tal varchar(10) NOT NULL, b char(10) NOT NULL, q int NOT NULL);
CREATE TABLE #b (base sysname NOT NULL, ok bit NOT NULL, error nvarchar(400) NULL, desde date NULL);

DECLARE @db sysname, @sql nvarchar(max), @primero date;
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
IF EXISTS (SELECT 1 FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB WHERE ADT_FECHA < @d)
    SET @primero = NULL
ELSE
    SELECT @primero = CONVERT(date, MIN(ADT_FECHA)) FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB;

INSERT INTO #r (Tienda, art, tal, b, q)
SELECT @tienda, LTRIM(RTRIM(COART)), LEFT(LTRIM(RTRIM(ISNULL(TALLE, ''''))), 10), '''', SUM(CAST(COCANT AS int))
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMB
 WHERE COCANT <> 0 AND LTRIM(RTRIM(COART)) <> ''''
 GROUP BY LTRIM(RTRIM(COART)), LEFT(LTRIM(RTRIM(ISNULL(TALLE, ''''))), 10)
HAVING SUM(CAST(COCANT AS int)) <> 0;

INSERT INTO #r (Tienda, art, tal, b, q)
SELECT @tienda, x.art, x.tal, CONVERT(char(10), x.b, 120), SUM(x.q)
  FROM (
    SELECT LTRIM(RTRIM(a.COART)) AS art, LEFT(LTRIM(RTRIM(ISNULL(a.TALLE, ''''))), 10) AS tal, CAST(a.COCANT AS int) AS q,
           CASE WHEN DATEFROMPARTS(YEAR(f.dia), MONTH(f.dia), 1) > DATEADD(day, -(DATEDIFF(day, ''19000101'', f.dia) % 7), f.dia)
                THEN DATEFROMPARTS(YEAR(f.dia), MONTH(f.dia), 1)
                ELSE DATEADD(day, -(DATEDIFF(day, ''19000101'', f.dia) % 7), f.dia) END AS b
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB a
     CROSS APPLY (SELECT CONVERT(date, a.ADT_FECHA) AS dia) f
     WHERE a.ADT_FECHA >= @d AND a.COCANT <> 0
  ) x
 WHERE x.art <> ''''
 GROUP BY x.art, x.tal, x.b
HAVING SUM(x.q) <> 0;';
    BEGIN TRY
        SET @primero = NULL;
        EXEC sp_executesql @sql, N'@tienda sysname, @d date, @primero date OUTPUT', @tienda = @db, @d = @d, @primero = @primero OUTPUT;
        INSERT INTO #b (base, ok, desde) VALUES (@db, 1, @primero);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

SELECT Tienda, art, tal, b, q FROM #r;
SELECT base, ok, error, CONVERT(char(10), desde, 120) AS desde FROM #b;

DROP TABLE #r;
DROP TABLE #b;
