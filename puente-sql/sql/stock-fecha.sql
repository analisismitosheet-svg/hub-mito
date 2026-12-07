/*
 * STOCK A UNA FECHA (hub: Compras > Análisis ventas, cuadro «Stock a una fecha»). SOLO LECTURA.
 *
 * Dragon no guarda una foto diaria del stock, pero cada base anota cada movimiento en
 * ZooLogic.ADT_COMB (auditoría de COMB: COCANT = cuánto cambió el stock del SKU, ADT_FECHA = día,
 * ADT_COMP = comprobante que lo movió). Sumando esos cambios desde la fecha hasta hoy se llega
 * al stock de hoy (COMB.COCANT) — se probó en NVOCED2: 25.557 contra 25.558 en toda la base.
 * Entonces: stock al cierre de @fecha = stock de hoy − lo que se movió después de @fecha.
 *
 * Movimientos posteriores a @fecha, en tres columnas (con su signo):
 *   ven = ventas y devoluciones (tickets, facturas, notas de crédito/débito)
 *   ent = el resto que sumó stock (movimientos de stock / transferencias que entran, etc.)
 *   sal = el resto que restó stock (remitos, transferencias que salen, ajustes negativos)
 *
 * El mismo script corre en los dos servidores: server.js le pasa a cada uno su lista de bases.
 * Parámetros: @fecha ('YYYY-MM-DD'), @bases (separadas por coma).
 * Resultados:
 *   1) renglones: Tienda, art, col, tal, hoy, ent, sal, ven, tra (solo SKUs con stock, tránsito o movimiento)
 *      tra = mercadería en tránsito HOY hacia esa base (COMB.ENTRANSITO > 0), aparte del stock: la usa
 *      Compras > Stock y venta (stock + tránsito, como el Power BI). No entra en «hoy» ni en el stock a una fecha.
 *   2) bases    : base, ok, error, desde (primer movimiento anotado en ADT_COMB, solo si es posterior a @fecha:
 *                 antes de ese día la base no tiene cómo reconstruir el stock)
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @d datetime = DATEADD(day, 1, CONVERT(date, @fecha, 23));

CREATE TABLE #r (Tienda sysname NOT NULL, art varchar(30) NOT NULL, col varchar(10) NOT NULL, tal varchar(10) NOT NULL,
                 hoy int NOT NULL, ent int NOT NULL, sal int NOT NULL, ven int NOT NULL, tra int NOT NULL);
CREATE TABLE #b (base sysname NOT NULL, ok bit NOT NULL, error nvarchar(400) NULL, desde date NULL);

DECLARE @db sysname, @sql nvarchar(max), @desde date;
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
-- ¿la auditoría llega hasta antes de @fecha? (EXISTS corta en el primero; el MIN recorre todo y solo hace falta si no)
IF @d > GETDATE() OR EXISTS (SELECT 1 FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB WHERE ADT_FECHA < @d)
    SET @desde = NULL
ELSE
    SELECT @desde = CONVERT(date, MIN(ADT_FECHA)) FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB;

INSERT INTO #r (Tienda, art, col, tal, hoy, ent, sal, ven, tra)
SELECT @tienda, x.art, x.col, x.tal, SUM(x.hoy), SUM(x.ent), SUM(x.sal), SUM(x.ven), SUM(x.tra)
  FROM (
    SELECT LTRIM(RTRIM(COART)) AS art, LTRIM(RTRIM(COCOL)) AS col, LTRIM(RTRIM(TALLE)) AS tal,
           CAST(COCANT AS int) AS hoy, 0 AS ent, 0 AS sal, 0 AS ven,
           CASE WHEN ENTRANSITO > 0 THEN CAST(ENTRANSITO AS int) ELSE 0 END AS tra
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.COMB
     WHERE COCANT <> 0 OR ENTRANSITO > 0
    UNION ALL
    SELECT LTRIM(RTRIM(COART)), LTRIM(RTRIM(COCOL)), LTRIM(RTRIM(TALLE)), 0,
           CASE WHEN m.venta = 0 AND COCANT > 0 THEN CAST(COCANT AS int) ELSE 0 END,
           CASE WHEN m.venta = 0 AND COCANT < 0 THEN CAST(COCANT AS int) ELSE 0 END,
           CASE WHEN m.venta = 1 THEN CAST(COCANT AS int) ELSE 0 END,
           0
      FROM ' + QUOTENAME(@db) + N'.ZooLogic.ADT_COMB
     CROSS APPLY (SELECT CASE WHEN ADT_COMP LIKE ''TICKET%'' OR ADT_COMP LIKE ''FACTURA%''
                               OR ADT_COMP LIKE ''NOTADECREDITO%'' OR ADT_COMP LIKE ''NOTADEDEBITO%'' THEN 1 ELSE 0 END AS venta) m
     WHERE ADT_FECHA >= @d AND COCANT <> 0
       AND @d <= GETDATE() -- fecha = hoy: no hay movimientos posteriores y no se recorre la auditoría
  ) x
 WHERE x.art <> ''''
 GROUP BY x.art, x.col, x.tal
HAVING SUM(x.hoy) <> 0 OR SUM(x.ent) <> 0 OR SUM(x.sal) <> 0 OR SUM(x.ven) <> 0 OR SUM(x.tra) <> 0;';
    BEGIN TRY
        SET @desde = NULL;
        EXEC sp_executesql @sql, N'@tienda sysname, @d datetime, @desde date OUTPUT', @tienda = @db, @d = @d, @desde = @desde OUTPUT;
        INSERT INTO #b (base, ok, desde) VALUES (@db, 1, @desde);
    END TRY
    BEGIN CATCH
        INSERT INTO #b (base, ok, error) VALUES (@db, 0, LEFT(ERROR_MESSAGE(), 400));
    END CATCH
    FETCH NEXT FROM c INTO @db;
END
CLOSE c;
DEALLOCATE c;

SELECT Tienda, art, col, tal, hoy, ent, sal, ven, tra FROM #r;
SELECT base, ok, error, CONVERT(char(10), desde, 120) AS desde FROM #b;

DROP TABLE #r;
DROP TABLE #b;
