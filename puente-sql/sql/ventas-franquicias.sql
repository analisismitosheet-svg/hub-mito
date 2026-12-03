/*
 * VENTAS DE FRANQUICIAS (Chat IA del hub: "¿cuánto vendió por mes la base CFU?").
 *
 * Lee COMPROBANTEV / COMPROBANTEVDET de cada base pedida, solo en las fechas pedidas.
 * Mismo criterio que Mayorista > Franquicias (venta_franquicias): facturas suman, notas de
 * crédito restan (por DESCFW), y además se dejan afuera los comprobantes ANULADO.
 * Importe = FTOTAL de la cabecera (con descuentos e impuestos; da igual que sumar MNTPTOT).
 *
 * El mismo script corre en los dos servidores (server.js le pasa a cada uno las bases):
 * las que no existen en un servidor vuelven con ok = 0 y "No está en este servidor".
 *
 * Solo lectura. Parámetros: @desde, @hasta ('YYYY-MM-DD', inclusive), @bases (separadas por coma),
 * @largo (10 = día, 7 = mes, 4 = año), @top (artículos por base, 0 = ninguno).
 * Las bases se validan contra sys.databases y van con QUOTENAME.
 *
 * Resultados (el puente los lee por posición: lo nuevo, siempre al final):
 *   1) serie     : base, periodo, comprobantes, unidades, importe
 *   2) articulos : base, articulo, descripcion, unidades, importe (los @top de más unidades)
 *   3) bases     : base, ok, error
 */
SET NOCOUNT ON;

DECLARE @d date = CONVERT(date, @desde, 23), @h date = DATEADD(day, 1, CONVERT(date, @hasta, 23));

CREATE TABLE #c (base sysname NOT NULL, periodo varchar(10) NOT NULL, codigo varchar(60) NOT NULL, importe money NOT NULL);
CREATE TABLE #l (base sysname NOT NULL, periodo varchar(10) NOT NULL, articulo varchar(60) NOT NULL,
                 descripcion nvarchar(200) NULL, unidades decimal(18, 2) NOT NULL, importe money NOT NULL);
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
;WITH cab AS (
    SELECT V.CODIGO, LEFT(CONVERT(char(10), V.FFCH, 23), @largo) AS periodo, V.FTOTAL,
           CASE WHEN UPPER(V.DESCFW) LIKE ''NOTADECREDITO%'' OR UPPER(V.DESCFW) LIKE ''TICKETNOTADECREDITO%'' THEN -1 ELSE 1 END AS signo
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEV V
     WHERE V.FFCH >= @d AND V.FFCH < @h
       AND ISNULL(V.ANULADO, 0) = 0
       AND (UPPER(V.DESCFW) LIKE ''FACTURA%'' OR UPPER(V.DESCFW) LIKE ''TICKETFACTURA%''
            OR UPPER(V.DESCFW) LIKE ''NOTADECREDITO%'' OR UPPER(V.DESCFW) LIKE ''TICKETNOTADECREDITO%'')
)
INSERT INTO #c (base, periodo, codigo, importe)
SELECT @base, periodo, CODIGO, signo * ISNULL(FTOTAL, 0) FROM cab;

;WITH cab AS (
    SELECT V.CODIGO, LEFT(CONVERT(char(10), V.FFCH, 23), @largo) AS periodo,
           CASE WHEN UPPER(V.DESCFW) LIKE ''NOTADECREDITO%'' OR UPPER(V.DESCFW) LIKE ''TICKETNOTADECREDITO%'' THEN -1 ELSE 1 END AS signo
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEV V
     WHERE V.FFCH >= @d AND V.FFCH < @h
       AND ISNULL(V.ANULADO, 0) = 0
       AND (UPPER(V.DESCFW) LIKE ''FACTURA%'' OR UPPER(V.DESCFW) LIKE ''TICKETFACTURA%''
            OR UPPER(V.DESCFW) LIKE ''NOTADECREDITO%'' OR UPPER(V.DESCFW) LIKE ''TICKETNOTADECREDITO%'')
)
INSERT INTO #l (base, periodo, articulo, descripcion, unidades, importe)
SELECT @base, cab.periodo, LTRIM(RTRIM(D.FART)), MAX(LTRIM(RTRIM(D.FTXT))),
       SUM(cab.signo * ISNULL(D.FCANT, 0)), SUM(cab.signo * ISNULL(D.MNTPTOT, 0))
  FROM cab
  JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEVDET D ON D.CODIGO = cab.CODIGO
 GROUP BY cab.periodo, LTRIM(RTRIM(D.FART));';
    BEGIN TRY
        EXEC sp_executesql @sql, N'@base sysname, @d date, @h date, @largo int',
             @base = @db, @d = @d, @h = @h, @largo = @largo;
        INSERT INTO #b (base, ok) VALUES (@db, 1);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH;
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

-- 1) Serie por base y período
SELECT s.base, s.periodo, s.comprobantes, ISNULL(u.unidades, 0) AS unidades, s.importe
  FROM (SELECT base, periodo, COUNT(DISTINCT codigo) AS comprobantes, SUM(importe) AS importe
          FROM #c GROUP BY base, periodo) s
  LEFT JOIN (SELECT base, periodo, SUM(unidades) AS unidades FROM #l GROUP BY base, periodo) u
         ON u.base = s.base AND u.periodo = s.periodo
 ORDER BY s.base, s.periodo;

-- 2) Artículos más vendidos del rango, por base
SELECT base, articulo, descripcion, unidades, importe
  FROM (SELECT base, articulo, MAX(descripcion) AS descripcion, SUM(unidades) AS unidades, SUM(importe) AS importe,
               ROW_NUMBER() OVER (PARTITION BY base ORDER BY SUM(unidades) DESC, SUM(importe) DESC) AS n
          FROM #l GROUP BY base, articulo) a
 WHERE n <= @top
 ORDER BY base, n;

-- 3) Bases leídas (y las pedidas que no existen en este servidor)
SELECT base, ok, error FROM #b
UNION ALL
SELECT LTRIM(RTRIM(value)), 0, N'No está en este servidor'
  FROM STRING_SPLIT(@bases, ',')
 WHERE LTRIM(RTRIM(value)) <> '' AND LTRIM(RTRIM(value)) NOT IN (SELECT base FROM #b);

DROP TABLE #c;
DROP TABLE #l;
DROP TABLE #b;
