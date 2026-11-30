/* ============================================================================
   Stock valorizado a costo, por sucursal (Administradores > Stock valorizado)

   La corre el Puente SQL con la acción { accion: 'stock_valorizado' } contra el
   SQL Server principal (M1T0O1\ZOOLOGIC), que es donde viven TODAS las bases
   DRAGONFISH_* del grupo.

   Qué hace:
     1. Arma el costo por artículo con la lista de precios "Compra" (LISTA0) de
        DRAGONFISH_INDOD, tomando el registro más nuevo por FECHAVIG. El costo en
        Dragon está cargado por artículo (CCOLOR/TALLE vienen vacíos salvo un
        puñado de casos), así que se valoriza por artículo, no por SKU.
     2. Recorre cada base DRAGONFISH_* a la que el usuario del puente tiene
        acceso y que tiene la tabla ZooLogic.COMB (el stock por SKU: COART,
        COCOL, TALLE, COCANT) y suma unidades y unidades x costo.
     3. Devuelve siete resultados:
          - una fila por base (unidades, valorizado, unidades sin costo, SKUs)
          - todos los artículos con stock, por valorizado (antes era un top 200)
          - una fila de contexto del costo (artículos con costo, última vigencia)
          - TODOS los artículos con stock y sin costo cargado (los que valen $0)
          - esos mismos, abiertos por sucursal (una fila por artículo y base)
          - el cruce sucursal x proveedor x material (para los filtros)
          - los nombres de esos proveedores y materiales.

   Los resultados se agregan al final y nunca se cambian de lugar: el puente los
   lee por posición, así que uno que todavía no conoce los últimos sigue
   encontrando los primeros donde siempre. Por eso el top de artículos sigue acá
   aunque la pantalla ya no lo muestre (28/10/2026, lo pidió sacar el usuario).

   Solo lectura: nada de INSERT/UPDATE/DELETE sobre las bases (las temporales
   #costo / #bases / #art son de la sesión y se tiran al cerrar).
   ============================================================================ */

SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

/* ---- 0. Bases que NO van al informe ----
   Las pidió sacar el usuario (27/10/2026): no son stock propio para valorizar.
   Quedan afuera del total, del detalle por sucursal y del top de artículos, y
   además no se recorren (el cálculo tarda menos). Para volver a sumar una,
   borrar su línea y reiniciar el puente. */
IF OBJECT_ID('tempdb..#fuera') IS NOT NULL DROP TABLE #fuera;
CREATE TABLE #fuera (base sysname PRIMARY KEY);
INSERT INTO #fuera (base) VALUES
  ('DRAGONFISH_DRAGON'),
  ('DRAGONFISH_TEMPOD'),
  ('DRAGONFISH_CAPACITA'),
  ('DRAGONFISH_SHOWROOM'),
  ('DRAGONFISH_CHILE'),
  ('DRAGONFISH_REPOLOC'),
  ('DRAGONFISH_ROBOD'),
  ('DRAGONFISH_CONSIGNA'),
  -- 02/11/2026: también las pidió sacar el usuario
  ('DRAGONFISH_MITOD'),
  ('DRAGONFISH_MITOSHD'),
  ('DRAGONFISH_NVOCED'),
  ('DRAGONFISH_9DEJULIO'),
  ('DRAGONFISH_CFW');

/* ---- 0b. Bases replicadas en DESKTOP-OA4GU6I ----
   Regla del 30/11/2026: lo que tiene réplica del Replicador SQL se lee de la réplica
   (servidor vinculado [DESKTOP-OA4GU6I] de este SQL, el mismo que usa
   DWH.dbo.vw_FACT_VENTAS_STOCK); el resto, de acá. Solo cambia de dónde sale el
   ZooLogic.COMB de esa base: costos, clasificaciones y descripciones siguen igual.
   Al sumar una réplica nueva, agregarla acá (no hace falta reiniciar el puente). */
IF OBJECT_ID('tempdb..#replica') IS NOT NULL DROP TABLE #replica;
CREATE TABLE #replica (base sysname PRIMARY KEY);
INSERT INTO #replica (base) VALUES
  ('DRAGONFISH_9DEJUL2'), ('DRAGONFISH_CFD'), ('DRAGONFISH_CFPO'), ('DRAGONFISH_CFR4'),
  ('DRAGONFISH_ESPINOD'), ('DRAGONFISH_FABRICA'), ('DRAGONFISH_LIBERD'), ('DRAGONFISH_MUNOZ'),
  ('DRAGONFISH_NVOCED2'), ('DRAGONFISH_RIVERAD'), ('DRAGONFISH_RUTA9D2'), ('DRAGONFISH_VCPD');

IF OBJECT_ID('tempdb..#comb') IS NOT NULL DROP TABLE #comb;
CREATE TABLE #comb (COART varchar(60) COLLATE DATABASE_DEFAULT, COCANT float, ENTRANSITO float);
DECLARE @src nvarchar(300);

/* ---- 1. Costo por artículo: lista "Compra" (LISTA0) de DRAGONFISH_INDOD ----
   La base de costos es INDO, no MITO (lo marcó el usuario el 28/10/2026): ahí
   está cargada la lista Compra entera (99.025 artículos contra 18.614 en MITO). */
IF OBJECT_ID('tempdb..#costo') IS NOT NULL DROP TABLE #costo;
CREATE TABLE #costo (art varchar(50) PRIMARY KEY, costo float, vigencia datetime);

INSERT INTO #costo (art, costo, vigencia)
SELECT art, costo, vigencia
  FROM (
    SELECT LTRIM(RTRIM(ARTICULO)) AS art,
           CAST(PDIRECTO AS float) AS costo,
           FECHAVIG AS vigencia,
           ROW_NUMBER() OVER (
             PARTITION BY LTRIM(RTRIM(ARTICULO))
             ORDER BY FECHAVIG DESC, HMODIFW DESC
           ) AS rn
      FROM DRAGONFISH_INDOD.ZooLogic.PRECIOAR
     WHERE LTRIM(RTRIM(LISTAPRE)) = 'LISTA0'
       AND LTRIM(RTRIM(ISNULL(ARTICULO, ''))) <> ''
  ) x
 WHERE rn = 1;

/* ---- 1b. Descripción por artículo: la de MITO y, lo que no está ahí, la de INDO.
   Se arma una sola vez en una temporal: salía mucho más caro repetir el join
   contra las dos tablas ART en cada agregación del final. ---- */
IF OBJECT_ID('tempdb..#desc') IS NOT NULL DROP TABLE #desc;
CREATE TABLE #desc (art varchar(50) PRIMARY KEY, descripcion varchar(200));

INSERT INTO #desc (art, descripcion)
SELECT art, MAX(descripcion)
  FROM (
    SELECT LTRIM(RTRIM(ARTCOD)) AS art, LTRIM(RTRIM(ISNULL(ARTDES, ''))) AS descripcion
      FROM DRAGONFISH_MITO.ZooLogic.ART
     WHERE LTRIM(RTRIM(ISNULL(ARTDES, ''))) <> ''
    UNION ALL
    SELECT LTRIM(RTRIM(ARTCOD)), LTRIM(RTRIM(ISNULL(ARTDES, '')))
      FROM DRAGONFISH_INDOD.ZooLogic.ART
     WHERE LTRIM(RTRIM(ISNULL(ARTDES, ''))) <> ''
  ) x
 WHERE art <> ''
 GROUP BY art;

/* ---- 1c. Artículos que NO van al informe: proveedor MKT y códigos de prueba ----
   Cuadros y material de marketing (proveedor MKT, 02/11/2026) y los artículos
   de prueba ('PRUEBA' y 'ARTPRUEBA', 03/11/2026): los pidió sacar el usuario.
   Quedan afuera de todo: unidades, valorizado, por artículo y sin costo. */
IF OBJECT_ID('tempdb..#sinprov') IS NOT NULL DROP TABLE #sinprov;
CREATE TABLE #sinprov (art varchar(50) PRIMARY KEY);

INSERT INTO #sinprov (art)
SELECT art FROM (
  SELECT LTRIM(RTRIM(ARTCOD)) AS art FROM DRAGONFISH_MITO.ZooLogic.ART WHERE LTRIM(RTRIM(ARTFAB)) IN ('MKT')
  UNION
  SELECT LTRIM(RTRIM(ARTCOD)) FROM DRAGONFISH_INDOD.ZooLogic.ART WHERE LTRIM(RTRIM(ARTFAB)) IN ('MKT')
  UNION
  SELECT 'PRUEBA'
  UNION
  SELECT 'ARTPRUEBA'
) x
WHERE art <> '';

/* ---- 1c-bis. Proveedor y material de cada artículo (filtros de la pantalla) ----
   Proveedor = ART.ARTFAB (el mismo campo que usa #sinprov), material = ART.MAT.
   Se toman de MITO y de INDO como #desc; el MAX() hace que, si en una base el
   campo viene vacío y en la otra cargado, gane el cargado.
   Los nombres salen de ZooLogic.PROV (CLCOD/CLNOM) y ZooLogic.MAT (MATCOD/MATDES)
   y viajan en una tablita aparte, no pegados a cada artículo: son ~11.500 filas y
   repetir ahí los nombres engordaba el JSON al pedo. */
IF OBJECT_ID('tempdb..#clas') IS NOT NULL DROP TABLE #clas;
CREATE TABLE #clas (art varchar(50) PRIMARY KEY, prov varchar(20), mat varchar(20));

INSERT INTO #clas (art, prov, mat)
SELECT art, MAX(prov), MAX(mat)
  FROM (
    SELECT LTRIM(RTRIM(ARTCOD)) AS art,
           LTRIM(RTRIM(ISNULL(ARTFAB, ''))) AS prov,
           LTRIM(RTRIM(ISNULL(MAT, ''))) AS mat
      FROM DRAGONFISH_MITO.ZooLogic.ART
    UNION ALL
    SELECT LTRIM(RTRIM(ARTCOD)),
           LTRIM(RTRIM(ISNULL(ARTFAB, ''))),
           LTRIM(RTRIM(ISNULL(MAT, '')))
      FROM DRAGONFISH_INDOD.ZooLogic.ART
  ) x
 WHERE art <> ''
 GROUP BY art;

/* Nombres de proveedores y materiales, los dos en la misma tabla con `tipo`.
   Al final se mandan solo los que tienen algún artículo con stock. */
IF OBJECT_ID('tempdb..#nomclas') IS NOT NULL DROP TABLE #nomclas;
CREATE TABLE #nomclas (tipo varchar(4), codigo varchar(20), nombre varchar(120), PRIMARY KEY (tipo, codigo));

INSERT INTO #nomclas (tipo, codigo, nombre)
SELECT 'prov', codigo, MAX(nombre)
  FROM (
    SELECT LTRIM(RTRIM(CLCOD)) AS codigo, LTRIM(RTRIM(ISNULL(CLNOM, ''))) AS nombre FROM DRAGONFISH_INDOD.ZooLogic.PROV
    UNION ALL
    SELECT LTRIM(RTRIM(CLCOD)), LTRIM(RTRIM(ISNULL(CLNOM, ''))) FROM DRAGONFISH_MITO.ZooLogic.PROV
  ) x
 WHERE codigo <> ''
 GROUP BY codigo;

INSERT INTO #nomclas (tipo, codigo, nombre)
SELECT 'mat', codigo, MAX(nombre)
  FROM (
    SELECT LTRIM(RTRIM(MATCOD)) AS codigo, LTRIM(RTRIM(ISNULL(MATDES, ''))) AS nombre FROM DRAGONFISH_INDOD.ZooLogic.MAT
    UNION ALL
    SELECT LTRIM(RTRIM(MATCOD)), LTRIM(RTRIM(ISNULL(MATDES, ''))) FROM DRAGONFISH_MITO.ZooLogic.MAT
  ) x
 WHERE codigo <> ''
 GROUP BY codigo;

/* ---- 1d. Costo de DRAGONFISH_NOMED: lista LISTA9 de la propia NOMED ----
   NOMED son insumos/avíos y no están en la lista Compra de INDO (valorizaba $0
   entera). El 02/11/2026 el usuario pidió valorizar TODO lo de NOMED con la
   LISTA9, tomada de DRAGONFISH_NOMED.ZooLogic.PRECIOAR (la de INDO no tiene esos
   artículos). Mismo criterio que #costo: la FECHAVIG más nueva por artículo.
   También es el RESPALDO de DRAGONFISH_FABRICA (02/11/2026): lo que no tiene
   LISTA0 se toma de esta LISTA9 (la LISTA9 de la propia FABRICA está vacía para
   esos artículos y la de NOMED los tiene). */
IF OBJECT_ID('tempdb..#costo9') IS NOT NULL DROP TABLE #costo9;
CREATE TABLE #costo9 (art varchar(50) PRIMARY KEY, costo float, vigencia datetime);

INSERT INTO #costo9 (art, costo, vigencia)
SELECT art, costo, vigencia
  FROM (
    SELECT LTRIM(RTRIM(ARTICULO)) AS art,
           CAST(PDIRECTO AS float) AS costo,
           FECHAVIG AS vigencia,
           ROW_NUMBER() OVER (
             PARTITION BY LTRIM(RTRIM(ARTICULO))
             ORDER BY FECHAVIG DESC, HMODIFW DESC
           ) AS rn
      FROM DRAGONFISH_NOMED.ZooLogic.PRECIOAR
     WHERE LTRIM(RTRIM(LISTAPRE)) = 'LISTA9'
       AND LTRIM(RTRIM(ISNULL(ARTICULO, ''))) <> ''
  ) x
 WHERE rn = 1;

/* ---- 1e. Costo de DRAGONFISH_OUTLETD: lista OUTLET de INDO ----
   Lo pidió el usuario el 02/11/2026: lo que está en la base Outlet se valoriza
   con la lista «OUTLET». Se toma de INDO (la base de costos, más al día que la
   copia de OUTLETD) con la FECHAVIG más nueva; lo que no tiene precio OUTLET
   cae a la LISTA0 (#costo) para no quedar en $0. */
IF OBJECT_ID('tempdb..#costoout') IS NOT NULL DROP TABLE #costoout;
CREATE TABLE #costoout (art varchar(50) PRIMARY KEY, costo float, vigencia datetime);

INSERT INTO #costoout (art, costo, vigencia)
SELECT art, costo, vigencia
  FROM (
    SELECT LTRIM(RTRIM(ARTICULO)) AS art,
           CAST(PDIRECTO AS float) AS costo,
           FECHAVIG AS vigencia,
           ROW_NUMBER() OVER (
             PARTITION BY LTRIM(RTRIM(ARTICULO))
             ORDER BY FECHAVIG DESC, HMODIFW DESC
           ) AS rn
      FROM DRAGONFISH_INDOD.ZooLogic.PRECIOAR
     WHERE LTRIM(RTRIM(LISTAPRE)) = 'OUTLET'
       AND LTRIM(RTRIM(ISNULL(ARTICULO, ''))) <> ''
  ) x
 WHERE rn = 1;

/* ---- 2. Una pasada por base ----
   Unidades = stock (COCANT > 0) + MERCADERÍA EN TRÁNSITO (ENTRANSITO > 0), pedido del
   usuario el 02/11/2026. Dragon descuenta del stock de origen al mandar y el envío
   figura en tránsito en UNA sola base hasta que se recibe (comprobado siguiendo un SKU
   por todas las bases), así que se suma una vez, con el costo de la base donde figura. */
IF OBJECT_ID('tempdb..#bases') IS NOT NULL DROP TABLE #bases;
-- unidades/valorizado ya incluyen lo que está en tránsito; transito/transito_val es esa parte sola
CREATE TABLE #bases (base sysname, unidades float, valorizado float, unidades_sin_costo float, skus int,
                     transito float, transito_val float);

IF OBJECT_ID('tempdb..#art') IS NOT NULL DROP TABLE #art;
-- costo = el que se usó en ESA base (NOMED LISTA9, OUTLETD OUTLET, el resto LISTA0); NULL = sin costo
-- transito_val y skus están para poder rearmar la fila de cada sucursal cuando se filtra por proveedor/material
CREATE TABLE #art (base sysname, art varchar(50), unidades float, valorizado float, costo float,
                   transito float, transito_val float, skus int);

DECLARE @b sysname, @sql nvarchar(max), @tc nvarchar(20), @tr nvarchar(20), @resp bit;
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
  SELECT d.name
    FROM sys.databases d
   WHERE d.database_id > 4
     AND d.state = 0
     AND HAS_DBACCESS(d.name) = 1
     AND d.name LIKE 'DRAGONFISH[_]%'
     AND d.name NOT LIKE '%[_]Publication[_]%'   -- bases internas de replicación
     AND NOT EXISTS (SELECT 1 FROM #fuera f WHERE f.base = d.name)
   ORDER BY d.name;

OPEN cur;
FETCH NEXT FROM cur INTO @b;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF OBJECT_ID(QUOTENAME(@b) + '.ZooLogic.COMB') IS NOT NULL
  BEGIN
    BEGIN TRY
      -- lista de costo de la base (k) y de respaldo (k9) si el artículo no está en la primera:
      --   NOMED: LISTA9 · FABRICA: LISTA0 y si no LISTA9 · OUTLETD: OUTLET y si no LISTA0 · resto: LISTA0
      SET @tc = CASE @b WHEN 'DRAGONFISH_NOMED' THEN N'#costo9' WHEN 'DRAGONFISH_OUTLETD' THEN N'#costoout' ELSE N'#costo' END;
      SET @tr = CASE @b WHEN 'DRAGONFISH_OUTLETD' THEN N'#costo' ELSE N'#costo9' END;
      SET @resp = CASE WHEN @b IN ('DRAGONFISH_FABRICA', 'DRAGONFISH_OUTLETD') THEN 1 ELSE 0 END;
      -- base replicada: su COMB (solo filas con stock o en tránsito) viene de DESKTOP-OA4GU6I
      SET @src = QUOTENAME(@b) + N'.ZooLogic.COMB';
      IF EXISTS (SELECT 1 FROM #replica r WHERE r.base = @b)
      BEGIN
        TRUNCATE TABLE #comb;
        SET @sql = N'INSERT INTO #comb (COART, COCANT, ENTRANSITO)
          SELECT q.COART, q.COCANT, q.ENTRANSITO FROM OPENQUERY([DESKTOP-OA4GU6I], ''SELECT COART, CAST(COCANT AS float) AS COCANT, CAST(ENTRANSITO AS float) AS ENTRANSITO FROM ' + QUOTENAME(@b) + N'.ZooLogic.COMB WHERE COCANT > 0 OR ENTRANSITO > 0'') q;';
        EXEC sp_executesql @sql;
        SET @src = N'#comb';
      END
      SET @sql = N'
        INSERT INTO #bases (base, unidades, valorizado, unidades_sin_costo, skus, transito, transito_val)
        SELECT @b,
               SUM(q.cant),
               SUM(q.cant * ISNULL(COALESCE(k.costo, k9.costo), 0)),
               SUM(CASE WHEN COALESCE(k.costo, k9.costo) IS NULL THEN q.cant ELSE 0 END),
               COUNT(*),
               SUM(q.trans),
               SUM(q.trans * ISNULL(COALESCE(k.costo, k9.costo), 0))
          FROM ' + @src + N' c
          CROSS APPLY (SELECT CASE WHEN c.ENTRANSITO > 0 THEN CAST(c.ENTRANSITO AS float) ELSE 0 END AS trans) t
          CROSS APPLY (SELECT CASE WHEN c.COCANT > 0 THEN CAST(c.COCANT AS float) ELSE 0 END + t.trans AS cant, t.trans) q
          LEFT JOIN ' + @tc + N' k ON k.art = LTRIM(RTRIM(c.COART))
          LEFT JOIN ' + @tr + N' k9 ON k9.art = LTRIM(RTRIM(c.COART)) AND @resp = 1
         WHERE (c.COCANT > 0 OR c.ENTRANSITO > 0)
           AND NOT EXISTS (SELECT 1 FROM #sinprov s WHERE s.art = LTRIM(RTRIM(c.COART)));

        INSERT INTO #art (base, art, unidades, valorizado, costo, transito, transito_val, skus)
        SELECT @b,
               LTRIM(RTRIM(c.COART)),
               SUM(q.cant),
               SUM(q.cant * ISNULL(COALESCE(k.costo, k9.costo), 0)),
               MAX(COALESCE(k.costo, k9.costo)),
               SUM(q.trans),
               SUM(q.trans * ISNULL(COALESCE(k.costo, k9.costo), 0)),
               COUNT(*)
          FROM ' + @src + N' c
          CROSS APPLY (SELECT CASE WHEN c.ENTRANSITO > 0 THEN CAST(c.ENTRANSITO AS float) ELSE 0 END AS trans) t
          CROSS APPLY (SELECT CASE WHEN c.COCANT > 0 THEN CAST(c.COCANT AS float) ELSE 0 END + t.trans AS cant, t.trans) q
          LEFT JOIN ' + @tc + N' k ON k.art = LTRIM(RTRIM(c.COART))
          LEFT JOIN ' + @tr + N' k9 ON k9.art = LTRIM(RTRIM(c.COART)) AND @resp = 1
         WHERE (c.COCANT > 0 OR c.ENTRANSITO > 0)
           AND NOT EXISTS (SELECT 1 FROM #sinprov s WHERE s.art = LTRIM(RTRIM(c.COART)))
         GROUP BY LTRIM(RTRIM(c.COART));';
      EXEC sp_executesql @sql, N'@b sysname, @resp bit', @b = @b, @resp = @resp;
    END TRY
    BEGIN CATCH
      /* Una base caída, en recuperación o sin permisos no tumba el informe */
    END CATCH
  END
  FETCH NEXT FROM cur INTO @b;
END
CLOSE cur;
DEALLOCATE cur;

/* ---- 2b. Artículos de DESARROLLO ----
   Todo lo que empieza con "DES" va bajo el proveedor DES / "DESARROLLO" (lo
   pidió el usuario el 03/11/2026): son muestras y desarrollos que en Dragon
   vienen sin proveedor o con cualquiera, y así se filtran de una.
   Antes se completan los artículos que tienen stock y no están en ninguna ART
   (si no, quedarían sin proveedor y la regla no los alcanzaría). */
INSERT INTO #clas (art, prov, mat)
SELECT DISTINCT a.art, '', ''
  FROM #art a
 WHERE NOT EXISTS (SELECT 1 FROM #clas c WHERE c.art = a.art);

UPDATE #clas SET prov = 'DES' WHERE art LIKE 'DES%';

DELETE FROM #nomclas WHERE tipo = 'prov' AND codigo = 'DES';
INSERT INTO #nomclas (tipo, codigo, nombre) VALUES ('prov', 'DES', 'DESARROLLO');

/* ---- 3. Resultados ---- */
SELECT base,
       ISNULL(unidades, 0) AS unidades,
       ISNULL(valorizado, 0) AS valorizado,
       ISNULL(unidades_sin_costo, 0) AS unidades_sin_costo,
       ISNULL(skus, 0) AS skus,
       ISNULL(transito, 0) AS transito,
       ISNULL(transito_val, 0) AS transito_val
  FROM #bases
 WHERE ISNULL(unidades, 0) <> 0
 ORDER BY valorizado DESC;

/* Artículo por artículo, sumando todas las sucursales: stock, costo y plata.
   Van TODOS (hoy ~11.000 con stock, unos 1,3 MB de JSON): era un TOP 200 y lo
   pidió entero el usuario el 28/10/2026 para la solapa "Por artículo". */
SELECT a.art AS articulo,
       MAX(ISNULL(d.descripcion, '')) AS descripcion,
       SUM(a.unidades) AS unidades,
       SUM(a.valorizado) AS valorizado,
       -- el de la lista Compra; si el artículo solo está en NOMED u OUTLETD, el de su lista
       COALESCE(MAX(CASE WHEN a.base NOT IN ('DRAGONFISH_NOMED', 'DRAGONFISH_OUTLETD') THEN a.costo END), MAX(a.costo)) AS costo,
       SUM(a.transito) AS transito,
       MAX(ISNULL(c.prov, '')) AS proveedor,
       MAX(ISNULL(c.mat, '')) AS material
  FROM #art a
  LEFT JOIN #desc d ON d.art = a.art
  LEFT JOIN #clas c ON c.art = a.art
 GROUP BY a.art
 ORDER BY SUM(a.valorizado) DESC;

SELECT COUNT(*) AS articulos_con_costo,
       MAX(vigencia) AS ultima_vigencia,
       MIN(vigencia) AS primera_vigencia
  FROM #costo;

/* Artículos con stock y SIN costo cargado: son los que suman unidades y $0.
   Van todos (no hay TOP) para poder cargarles el costo. Se mira el costo de
   cada base (`a.costo`): en NOMED falta en la LISTA9, en el resto en la LISTA0.

   `unidades_val` son las que están en bases que SÍ valorizan algo; el resto
   (`unidades` - `unidades_val`) vive en las bases de insumos tipo NOMED, que la
   pantalla deja afuera del total salvo que se aprete el botón ámbar. Así el
   listado se filtra igual que el total y no arranca con 4.000 avíos. */
SELECT a.art AS articulo,
       MAX(ISNULL(d.descripcion, '')) AS descripcion,
       SUM(a.unidades) AS unidades,
       SUM(CASE WHEN v.base IS NOT NULL THEN a.unidades ELSE 0 END) AS unidades_val,
       COUNT(DISTINCT a.base) AS sucursales,
       STRING_AGG(REPLACE(a.base, 'DRAGONFISH_', ''), ' · ') WITHIN GROUP (ORDER BY a.base) AS bases,
       MAX(ISNULL(c.prov, '')) AS proveedor,
       MAX(ISNULL(c.mat, '')) AS material
  FROM #art a
  LEFT JOIN #desc d ON d.art = a.art
  LEFT JOIN #clas c ON c.art = a.art
  LEFT JOIN (SELECT base FROM #bases WHERE ISNULL(valorizado, 0) > 0) v ON v.base = a.base
 WHERE a.costo IS NULL
 GROUP BY a.art
 ORDER BY SUM(CASE WHEN v.base IS NOT NULL THEN a.unidades ELSE 0 END) DESC, SUM(a.unidades) DESC;

/* Lo mismo, abierto por sucursal: una fila por artículo y base. Es lo que la
   pantalla despliega debajo de cada artículo para saber DÓNDE están esas
   unidades, y lo que baja a la hoja «Sin costo x sucursal» del Excel.
   `valoriza` marca si esa base suma al total (las de insumos tipo NOMED valen
   $0 enteras y quedan afuera salvo que se apriete el botón ámbar). */
SELECT a.art AS articulo,
       a.base,
       a.unidades,
       CASE WHEN v.base IS NOT NULL THEN 1 ELSE 0 END AS valoriza
  FROM #art a
  LEFT JOIN (SELECT base FROM #bases WHERE ISNULL(valorizado, 0) > 0) v ON v.base = a.base
 WHERE a.costo IS NULL
 ORDER BY a.art, a.unidades DESC;

/* Cruce sucursal x proveedor x material: lo que necesita la pantalla para que
   las tarjetas, la tabla por sucursal y sus totales respondan a los filtros.
   Mandar el detalle artículo x base serían decenas de miles de filas; agrupado
   así son unos pocos miles y la cuenta da exactamente igual, porque cada
   artículo cae en un solo proveedor y un solo material.
   Sin filtros la pantalla sigue usando la primera consulta (la de #bases), así
   que un puente que todavía no manda esto no cambia en nada. */
SELECT a.base,
       ISNULL(c.prov, '') AS proveedor,
       ISNULL(c.mat, '') AS material,
       SUM(a.unidades) AS unidades,
       SUM(a.valorizado) AS valorizado,
       SUM(CASE WHEN a.costo IS NULL THEN a.unidades ELSE 0 END) AS unidades_sin_costo,
       SUM(a.skus) AS skus,
       SUM(a.transito) AS transito,
       SUM(a.transito_val) AS transito_val
  FROM #art a
  LEFT JOIN #clas c ON c.art = a.art
 GROUP BY a.base, ISNULL(c.prov, ''), ISNULL(c.mat, '');

/* Nombres para esos códigos, solo los que tienen algún artículo con stock
   (la tabla de proveedores entera tiene miles y no hace falta mandarla). */
SELECT n.tipo, n.codigo, n.nombre
  FROM #nomclas n
 WHERE (n.tipo = 'prov' AND EXISTS (SELECT 1 FROM #art a JOIN #clas c ON c.art = a.art WHERE c.prov = n.codigo))
    OR (n.tipo = 'mat'  AND EXISTS (SELECT 1 FROM #art a JOIN #clas c ON c.art = a.art WHERE c.mat  = n.codigo))
 ORDER BY n.tipo, n.nombre;

/* Artículo por artículo DENTRO de cada base: es lo que se despliega al abrir una
   fila de la tabla por sucursal. No repite descripción, proveedor ni material
   (eso ya viaja una vez en el listado por artículo): solo la base, el código y
   los números, que es lo que cambia de una sucursal a otra. */
SELECT a.base,
       a.art AS articulo,
       a.unidades,
       a.valorizado,
       a.costo,
       a.transito
  FROM #art a
 ORDER BY a.base, a.valorizado DESC, a.unidades DESC;
