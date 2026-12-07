/*
 * VENTA POR DÍA DE LA SEMANA Y RANGO DE HORA (hub: Compras > Análisis ventas, cuadro «Rango horario»). SOLO LECTURA.
 *
 * Igual que analisis-ventas.sql (mismos comprobantes y criterios que DWH.dbo.vw_FACT_VENTAS_STOCK)
 * pero agrupado por local, día de la semana, hora de alta del comprobante (HALTAFW) y artículo,
 * para poder filtrar después por las tipificaciones del artículo en el puente.
 *   dw   = día de la semana, 0 = domingo … 6 = sábado (no depende de SET DATEFIRST: 07/01/1900 fue domingo)
 *   hh   = hora (0..23) de HALTAFW; -1 si viene vacía o rara
 *   cant = FCANT * SIGNOMOV (0 si el SKU no está en la COMB), monto = MNTPTOT * SIGNOMOV (con IVA)
 *
 * Parámetros: @desde, @hasta ('YYYY-MM-DD', inclusive), @bases (separadas por coma).
 * Resultados:
 *   1) renglones: Tienda, dw, hh, art, cant, monto
 *   2) bases    : base, ok, error
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @d date = CONVERT(date, @desde, 23), @h date = DATEADD(day, 1, CONVERT(date, @hasta, 23));

CREATE TABLE #r (Tienda sysname NOT NULL, dw tinyint NOT NULL, hh smallint NOT NULL, art varchar(60) NOT NULL,
                 cant int NOT NULL, monto decimal(18, 2) NOT NULL);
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
INSERT INTO #r (Tienda, dw, hh, art, cant, monto)
SELECT @tienda, x.dw, x.hh, x.art, SUM(x.cant), SUM(x.monto)
  FROM (
    SELECT DATEDIFF(day, ''19000107'', cab.FFCH) % 7 AS dw,
           CASE WHEN LEN(LTRIM(cab.HALTAFW)) >= 2 AND ISNUMERIC(LEFT(LTRIM(cab.HALTAFW), 2)) = 1
                     AND CAST(LEFT(LTRIM(cab.HALTAFW), 2) AS int) BETWEEN 0 AND 23
                THEN CAST(LEFT(LTRIM(cab.HALTAFW), 2) AS int) ELSE -1 END AS hh,
           LTRIM(RTRIM(det.FART)) AS art,
           CASE WHEN COMB.COART IS NULL THEN 0 ELSE CAST(det.FCANT * cab.SIGNOMOV AS int) END AS cant,
           ISNULL(det.MNTPTOT, 0) * cab.SIGNOMOV AS monto
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEV cab
      JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEVDET det ON det.codigo = cab.codigo
      LEFT JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMB COMB
             ON COMB.COART = det.FART AND COMB.COCOL = det.CCOLOR AND COMB.TALLE = det.TALLE
     WHERE cab.FFCH >= @d AND cab.FFCH < @h
       AND ' + QUOTENAME(@db) + N'.Funciones.ObtenerIdentificadorDeComprobante(cab.FACTTIPO) IN (''TFC'',''FEN'',''TNC'',''CEN'',''FCV'',''NCV'')
  ) x
 GROUP BY x.dw, x.hh, x.art;';
    BEGIN TRY
        EXEC sp_executesql @sql, N'@tienda sysname, @d date, @h date', @tienda = @db, @d = @d, @h = @h;
        INSERT INTO #b (base, ok) VALUES (@db, 1);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH;
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

SELECT Tienda, dw, hh, art, cant, monto FROM #r;

SELECT base, ok, error FROM #b
UNION ALL
SELECT LTRIM(RTRIM(value)), 0, N'No está en este servidor'
  FROM STRING_SPLIT(@bases, ',')
 WHERE LTRIM(RTRIM(value)) <> '' AND LTRIM(RTRIM(value)) NOT IN (SELECT base FROM #b);

DROP TABLE #r;
DROP TABLE #b;
