/*
 * VENTA POR VENDEDOR Y SKU DE LOS ARTÍCULOS QUE EMPIEZAN CON @art (hub: Supervisores, pestaña SR). SOLO LECTURA.
 *
 * Igual que supervisores.sql pero con color y talle, y solo los artículos que empiezan con @art (ej. 'SR').
 *
 * Mismos comprobantes y criterios que analisis-ventas.sql / DWH.dbo.vw_FACT_VENTAS_STOCK, y la promo y el vendedor
 * como los saca el DWH (fn_union_fact_venta_stock): PROMDET (la primera promo del renglón), PROMOS y VEN.
 *   pv    = punto de venta (FPTOVEN): el 39 de 9 de Julio es la WEB; el PBI deja afuera el 1, el 39 y el 94 de CFD
 *   ven   = FVEN (código del vendedor = legajo), vnom = VEN.CLNOM
 *   cant  = FCANT * SIGNOMOV (0 si el SKU no está en la COMB), monto = MNTPTOT * SIGNOMOV (con IVA)
 *   prom  = PROMDET.CANTIDAD * SIGNOMOV (cantidad de promos del renglón)
 *   tk    = código del comprobante si es de venta (SIGNOMOV > 0; las notas de crédito van NULL), para contar tickets
 *           distintos (ticket promedio). Agrupa también por comprobante: sale una fila por ticket y SKU.
 *
 * Parámetros: @desde, @hasta ('YYYY-MM-DD', inclusive), @art (comienzo del código), @bases (separadas por coma).
 * Resultados:
 *   1) renglones: Tienda, f, pv, ven, vnom, art, col, tal, promo, pdesc, cant, monto, prom, tk
 *   2) bases    : base, ok, error
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @d date = CONVERT(date, @desde, 23), @h date = DATEADD(day, 1, CONVERT(date, @hasta, 23));
-- comienzo del código: solo letras y números (lo valida también el puente), con el % de LIKE
DECLARE @pre varchar(30) = LEFT(@art, 20) + '%';

CREATE TABLE #r (Tienda sysname NOT NULL, f date NOT NULL, pv int NULL, ven varchar(20) NOT NULL, vnom nvarchar(80) NULL,
                 art varchar(60) NOT NULL, col varchar(20) NOT NULL, tal varchar(20) NOT NULL, promo varchar(40) NOT NULL, pdesc nvarchar(120) NULL,
                 cant int NOT NULL, monto decimal(18, 2) NOT NULL, prom decimal(18, 2) NOT NULL, tk varchar(60) NULL);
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
INSERT INTO #r (Tienda, f, pv, ven, vnom, art, col, tal, promo, pdesc, cant, monto, prom, tk)
SELECT @tienda, x.f, x.pv, x.ven, MAX(x.vnom), x.art, x.col, x.tal, x.promo, MAX(x.pdesc), SUM(x.cant), SUM(x.monto), SUM(x.prom), x.tk
  FROM (
    SELECT CAST(cab.FFCH AS date) AS f,
           cab.FPTOVEN AS pv,
           ISNULL(LTRIM(RTRIM(cab.FVEN)), '''') AS ven,
           LTRIM(RTRIM(V.CLNOM)) AS vnom,
           LTRIM(RTRIM(det.FART)) AS art,
           ISNULL(LTRIM(RTRIM(det.CCOLOR)), '''') AS col,
           ISNULL(LTRIM(RTRIM(det.TALLE)), '''') AS tal,
           ISNULL(LTRIM(RTRIM(PD.PROMO)), '''') AS promo,
           LTRIM(RTRIM(P.DESCRIP)) AS pdesc,
           CASE WHEN COMB.COART IS NULL THEN 0 ELSE CAST(det.FCANT * cab.SIGNOMOV AS int) END AS cant,
           ISNULL(det.MNTPTOT, 0) * cab.SIGNOMOV AS monto,
           ISNULL(PD.CANTIDAD, 0) * cab.SIGNOMOV AS prom,
           CASE WHEN cab.SIGNOMOV > 0 THEN CAST(cab.codigo AS varchar(60)) END AS tk
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEV cab
      JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMPROBANTEVDET det ON det.codigo = cab.codigo
      OUTER APPLY (
          SELECT TOP 1 pr.PROMO, pr.CANTIDAD
            FROM ' + QUOTENAME(@db) + N'.ZooLogic.PROMDET pr
           WHERE pr.codigo = cab.codigo AND pr.NROITEM = det.NROITEM
           ORDER BY pr.PROMO
      ) PD
      LEFT JOIN ' + QUOTENAME(@db) + N'.ZooLogic.PROMOS P ON P.CODIGO = PD.PROMO
      LEFT JOIN ' + QUOTENAME(@db) + N'.ZooLogic.VEN V ON V.CLCOD = cab.FVEN
      LEFT JOIN ' + QUOTENAME(@db) + N'.ZooLogic.COMB COMB
             ON COMB.COART = det.FART AND COMB.COCOL = det.CCOLOR AND COMB.TALLE = det.TALLE
     WHERE cab.FFCH >= @d AND cab.FFCH < @h
       AND det.FART LIKE @pre
       AND ' + QUOTENAME(@db) + N'.Funciones.ObtenerIdentificadorDeComprobante(cab.FACTTIPO) IN (''TFC'',''FEN'',''TNC'',''CEN'',''FCV'',''NCV'')
  ) x
 GROUP BY x.f, x.pv, x.ven, x.art, x.col, x.tal, x.promo, x.tk;';
    BEGIN TRY
        EXEC sp_executesql @sql, N'@tienda sysname, @d date, @h date, @pre varchar(30)', @tienda = @db, @d = @d, @h = @h, @pre = @pre;
        INSERT INTO #b (base, ok) VALUES (@db, 1);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH;
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

SELECT Tienda, CONVERT(char(10), f, 23) AS f, pv, ven, vnom, art, col, tal, promo, pdesc, cant, monto, prom, tk FROM #r;

SELECT base, ok, error FROM #b
UNION ALL
SELECT LTRIM(RTRIM(value)), 0, N'No está en este servidor'
  FROM STRING_SPLIT(@bases, ',')
 WHERE LTRIM(RTRIM(value)) <> '' AND LTRIM(RTRIM(value)) NOT IN (SELECT base FROM #b);

DROP TABLE #r;
DROP TABLE #b;
