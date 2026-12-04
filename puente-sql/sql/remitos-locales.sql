/*
 * REMITOS ENTRE LOCALES (hub: Stock > Remitos entre locales). SOLO LECTURA.
 * Ver docs/mapa/Remitos entre locales.md y puente-sql/remitos-locales.js.
 *
 * Parámetros: @desde, @hasta (fechas de salida, @hasta incluido), @bases (separadas por coma),
 *             @clientes (códigos de cliente de los locales en los remitos, separados por coma).
 *
 * Resultados (de todas las bases de @bases que estén en este servidor):
 *   1) sal  : base, rem, fecha, hora, cli, art, col, tal, cant  — renglones de los remitos (FACTTIPO 11,
 *             no anulados) a un cliente de @clientes, salidos entre 15 días antes de @desde y @hasta (los
 *             anteriores a @desde solo sirven para no tomar como «entrada sin salida» lo que llega tarde)
 *   2) tra  : base, orig, rem, fecha, hora                         — transferencias que entraron a la base
 *             (MTRANS) desde 3 días antes de @desde
 *   3) acep : base, orig, rem, fecha, hora, usr, art, col, tal, cant — lo aceptado (MSTOCK DIRMOV 1 +
 *             DETMSTOCK) desde 3 días antes de @desde
 *   4) bases: base, ok, error, ult_tra (fecha de la última transferencia que entró)
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @antes date = DATEADD(day, -3, @desde);
DECLARE @previo date = DATEADD(day, -15, @desde);
DECLARE @fin date = DATEADD(day, 1, @hasta);

CREATE TABLE #s (base sysname, rem varchar(20), fecha date, hora varchar(8), cli varchar(20),
                 art varchar(30), col varchar(10), tal varchar(10), cant int);
CREATE TABLE #t (base sysname, orig varchar(20), rem varchar(20), fecha date, hora varchar(8));
CREATE TABLE #a (base sysname, orig varchar(20), rem varchar(20), fecha date, hora varchar(8), usr varchar(100),
                 art varchar(30), col varchar(10), tal varchar(10), cant int);
CREATE TABLE #b (base sysname, ok bit, error nvarchar(400) NULL, ult_tra datetime NULL);

DECLARE @db sysname, @sql nvarchar(max);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT d.name FROM sys.databases d
      JOIN (SELECT LTRIM(RTRIM(value)) AS name FROM STRING_SPLIT(@bases, ',')) p ON p.name = d.name;
OPEN c;
FETCH NEXT FROM c INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
    BEGIN TRY
        SET @sql = N'
INSERT #s
SELECT @db, ''R '' + RIGHT(''0000'' + CAST(v.FPTOVEN AS varchar(4)), 4) + ''-'' + RIGHT(''00000000'' + CAST(v.FNUMCOMP AS varchar(8)), 8),
       v.FALTAFW, RTRIM(v.HALTAFW), RTRIM(v.FPERSON), RTRIM(d.FART), RTRIM(d.CCOLOR), RTRIM(d.TALLE), SUM(d.FCANT)
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEV v
  JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEVDET d ON d.CODIGO = v.CODIGO
 WHERE v.FACTTIPO = 11 AND v.ANULADO = 0 AND v.FFCH >= @previo AND v.FFCH < @fin
   AND RTRIM(v.FPERSON) COLLATE DATABASE_DEFAULT IN (SELECT LTRIM(RTRIM(value)) FROM STRING_SPLIT(@clientes, '',''))
   AND d.FCANT <> 0
 GROUP BY v.FPTOVEN, v.FNUMCOMP, v.FALTAFW, v.HALTAFW, v.FPERSON, d.FART, d.CCOLOR, d.TALLE;

INSERT #t
SELECT @db, RTRIM(t.ORIGDEST), RTRIM(t.REMITO), MIN(t.FALTAFW), MIN(RTRIM(t.HALTAFW))
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.MTRANS t
 WHERE t.FECHA >= @antes AND t.DIRMOV = 1 AND t.ANULADO = 0
 GROUP BY t.ORIGDEST, t.REMITO;

INSERT #a
SELECT @db, RTRIM(m.ORIGDEST), RTRIM(m.REMITO), MIN(m.FALTAFW), MIN(RTRIM(m.HALTAFW)), MIN(RTRIM(m.UALTAFW)),
       RTRIM(d.MART), RTRIM(d.CCOLOR), RTRIM(d.TALLE), SUM(d.CANTI)
  FROM ' + QUOTENAME(@db) + N'.ZooLogic.MSTOCK m
  JOIN ' + QUOTENAME(@db) + N'.ZooLogic.DETMSTOCK d ON d.NUMR = m.CODIGO
 WHERE m.DIRMOV = 1 AND m.ANULADO = 0 AND m.FECHA >= @antes AND RTRIM(m.REMITO) <> ''''
 GROUP BY m.ORIGDEST, m.REMITO, d.MART, d.CCOLOR, d.TALLE;

INSERT #b SELECT @db, 1, NULL, (SELECT MAX(FALTAFW) FROM ' + QUOTENAME(@db) + N'.ZooLogic.MTRANS);';
        EXEC sp_executesql @sql, N'@db sysname, @previo date, @fin date, @antes date, @clientes nvarchar(4000)',
             @db = @db, @previo = @previo, @fin = @fin, @antes = @antes, @clientes = @clientes;
    END TRY
    BEGIN CATCH
        INSERT #b VALUES (@db, 0, ERROR_MESSAGE(), NULL);
    END CATCH
    FETCH NEXT FROM c INTO @db;
END
CLOSE c; DEALLOCATE c;

SELECT * FROM #s;
SELECT * FROM #t;
SELECT * FROM #a;
SELECT * FROM #b;
