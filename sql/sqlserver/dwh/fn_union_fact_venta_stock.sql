USE [DWH]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE OR ALTER FUNCTION dbo.fn_union_fact_venta_stock ()
RETURNS NVARCHAR(MAX)
AS
BEGIN
    DECLARE @Sql NVARCHAR(MAX) = N'';
    DECLARE @DatabaseName NVARCHAR(255);
    DECLARE @BaseSql NVARCHAR(MAX);

    DECLARE db_cursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT N.BD
    FROM NombresBD N
    INNER JOIN sys.databases D
        ON D.name = N.BD
    WHERE D.state_desc = 'ONLINE'
      AND N.BD NOT IN ('DRAGONFISH_MITOD', 'DRAGONFISH_MITOSHD', 'DRAGONFISH_DEPO2D');

    OPEN db_cursor;
    FETCH NEXT FROM db_cursor INTO @DatabaseName;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        IF @DatabaseName IN (
            'DRAGONFISH_9DEJUL2',
            'DRAGONFISH_CFD',
            'DRAGONFISH_CFPO',
            'DRAGONFISH_CFR4',
            'DRAGONFISH_LIBERD',
            'DRAGONFISH_ESPINOD',
            'DRAGONFISH_FABRICA',
            'DRAGONFISH_MUNOZ',
            'DRAGONFISH_NVOCED2',
            'DRAGONFISH_RIVERAD',
            'DRAGONFISH_RUTA9D2',
            'DRAGONFISH_VCPD'
        )
        BEGIN
            SET @BaseSql = N'SELECT CONVERT(VARCHAR(19), GETDATE(), 120) AS Fecha
                    , ''00:00:00'' COLLATE DATABASE_DEFAULT AS HORA
                    , '''' COLLATE DATABASE_DEFAULT AS COMPROBANTE
                    , NULL AS PUNTO_VENTA
                    , COART COLLATE DATABASE_DEFAULT AS ID_ART
                    , TALLE COLLATE DATABASE_DEFAULT AS ID_TALLE
                    , COCOL COLLATE DATABASE_DEFAULT AS ID_COLOR
                    , COCOD COLLATE DATABASE_DEFAULT AS ID_COMB
                    , COCANT AS CANT
                    , NULL AS MONTO
                    , ENTRANSITO
                    , ''' + @DatabaseName + N''' COLLATE DATABASE_DEFAULT AS Tienda
                    , '''' COLLATE DATABASE_DEFAULT AS COD_CLIENTE
                    , '''' COLLATE DATABASE_DEFAULT AS Cliente
                    , ''STOCK'' COLLATE DATABASE_DEFAULT AS Tipo
                    , '''' COLLATE DATABASE_DEFAULT AS Observaciones
                    , NULL AS PROMO
                    , NULL AS ID_PROMO
                    , NULL AS DESC_PROMO
                    , NULL AS VENDEDOR
                FROM OPENQUERY([DESKTOP-OA4GU6I], ''
                    SELECT COART, TALLE, COCOL, COCOD, COCANT, ENTRANSITO
                    FROM [' + @DatabaseName + N'].ZooLogic.COMB
                '') AS S
                UNION ALL
                SELECT
                      Q.Fecha COLLATE DATABASE_DEFAULT AS Fecha
                    , Q.HORA COLLATE DATABASE_DEFAULT AS HORA
                    , Q.COMPROBANTE COLLATE DATABASE_DEFAULT AS COMPROBANTE
                    , Q.PUNTO_VENTA
                    , Q.ID_ART COLLATE DATABASE_DEFAULT AS ID_ART
                    , Q.ID_TALLE COLLATE DATABASE_DEFAULT AS ID_TALLE
                    , Q.ID_COLOR COLLATE DATABASE_DEFAULT AS ID_COLOR
                    , Q.ID_COMB COLLATE DATABASE_DEFAULT AS ID_COMB
                    , Q.CANT
                    , Q.MONTO
                    , 0 AS ENTRANSITO
                    , ''' + @DatabaseName + N''' COLLATE DATABASE_DEFAULT AS Tienda
                    , Q.COD_CLIENTE COLLATE DATABASE_DEFAULT AS COD_CLIENTE
                    , Q.Cliente COLLATE DATABASE_DEFAULT AS Cliente
                    , ''VENTA'' COLLATE DATABASE_DEFAULT AS Tipo
                    , Q.Observaciones COLLATE DATABASE_DEFAULT AS Observaciones
                    , Q.PROMO
                    , Q.ID_PROMO COLLATE DATABASE_DEFAULT AS ID_PROMO
                    , Q.DESC_PROMO COLLATE DATABASE_DEFAULT AS DESC_PROMO
                    , Q.VENDEDOR COLLATE DATABASE_DEFAULT AS VENDEDOR
                FROM OPENQUERY([DESKTOP-OA4GU6I], ''
                    SELECT CONVERT(NVARCHAR(30), FFCH, 120) AS Fecha
                        , cab.HALTAFW AS HORA
                        , CAST([' + @DatabaseName + N'].Funciones.IdentificadorDeComprobanteParaListado(cab.FACTTIPO, cab.FLETRA, cab.FPTOVEN, cab.FNUMCOMP) AS VARCHAR(26)) AS COMPROBANTE
                        , cab.FPTOVEN AS PUNTO_VENTA
                        , FART AS ID_ART
                        , det.TALLE AS ID_TALLE
                        , CCOLOR AS ID_COLOR
                        , COALESCE(COMB.COCOD, RTRIM(FART) + '''' '''' + RTRIM(CCOLOR) + '''' '''' + RTRIM(det.TALLE)) AS ID_COMB
                        , CASE WHEN COMB.COART IS NULL THEN 0 ELSE FCANT * SIGNOMOV END AS CANT
                        , MNTPTOT * SIGNOMOV AS MONTO
                        , FPERSON AS COD_CLIENTE
                        , FCLIENTE AS Cliente
                        , CONVERT(VARCHAR(MAX), FOBS) AS Observaciones
                        , ISNULL(PD.CANTIDAD, 0) * SIGNOMOV AS PROMO
                        , PD.PROMO AS ID_PROMO
                        , P.DESCRIP AS DESC_PROMO
                        , V.CLNOM AS VENDEDOR
                    FROM [' + @DatabaseName + N'].ZooLogic.COMPROBANTEV cab
                    INNER JOIN [' + @DatabaseName + N'].ZooLogic.COMPROBANTEVDET det ON det.codigo = cab.codigo
                    OUTER APPLY (
                        SELECT TOP 1 x.PROMO, x.CANTIDAD
                        FROM [' + @DatabaseName + N'].ZooLogic.PROMDET x
                        WHERE x.codigo = cab.codigo AND x.NROITEM = det.NROITEM
                        ORDER BY x.PROMO
                    ) PD
                    LEFT JOIN [' + @DatabaseName + N'].ZooLogic.PROMOS P ON P.CODIGO = PD.PROMO
                    LEFT JOIN [' + @DatabaseName + N'].ZooLogic.VEN V ON V.CLCOD = cab.FVEN
                    LEFT JOIN [' + @DatabaseName + N'].ZooLogic.COMB COMB ON COMB.COART = FART AND COMB.COCOL = CCOLOR AND COMB.TALLE = det.TALLE
                    WHERE [' + @DatabaseName + N'].Funciones.ObtenerIdentificadorDeComprobante(cab.FACTTIPO) IN (''''TFC'''',''''FEN'''',''''TNC'''',''''CEN'''',''''FCV'''',''''NCV'''')
                      AND FFCH >= ''''2025-01-01''''
                '') AS Q';
        END
        ELSE
        BEGIN
            SET @BaseSql = N'SELECT CONVERT(VARCHAR(19), GETDATE(), 120) AS Fecha
                    , ''00:00:00'' AS HORA
                    , '''' AS COMPROBANTE
                    , NULL AS PUNTO_VENTA
                    , COART AS ID_ART
                    , TALLE AS ID_TALLE
                    , COCOL AS ID_COLOR
                    , COCOD AS ID_COMB
                    , COCANT AS CANT
                    , NULL AS MONTO
                    , ENTRANSITO
                    , ''' + @DatabaseName + N''' AS Tienda
                    , '''' AS COD_CLIENTE
                    , '''' AS Cliente
                    , ''STOCK'' AS Tipo
                    , '''' AS Observaciones
                    , NULL AS PROMO
                    , NULL AS ID_PROMO
                    , NULL AS DESC_PROMO
                    , NULL AS VENDEDOR
                FROM [' + @DatabaseName + N'].ZooLogic.COMB
                UNION ALL
                SELECT CONVERT(NVARCHAR(30), FFCH, 120) AS Fecha
                    , cab.HALTAFW AS HORA
                    , CAST([' + @DatabaseName + N'].Funciones.IdentificadorDeComprobanteParaListado(cab.FACTTIPO, cab.FLETRA, cab.FPTOVEN, cab.FNUMCOMP) AS VARCHAR(26)) AS COMPROBANTE
                    , cab.FPTOVEN AS PUNTO_VENTA
                    , FART AS ID_ART
                    , det.TALLE AS ID_TALLE
                    , CCOLOR AS ID_COLOR
                    , COALESCE(COMB.COCOD, RTRIM(FART) + '' '' + RTRIM(CCOLOR) + '' '' + RTRIM(det.TALLE)) AS ID_COMB
                    , CASE WHEN COMB.COART IS NULL THEN 0 ELSE FCANT * SIGNOMOV END AS CANT
                    , MNTPTOT * SIGNOMOV AS MONTO
                    , 0 AS ENTRANSITO
                    , ''' + @DatabaseName + N''' AS Tienda
                    , FPERSON AS COD_CLIENTE
                    , FCLIENTE AS Cliente
                    , ''VENTA'' AS Tipo
                    , CONVERT(VARCHAR(MAX), FOBS) AS Observaciones
                    , ISNULL(PD.CANTIDAD, 0) * SIGNOMOV AS PROMO
                    , PD.PROMO AS ID_PROMO
                    , P.DESCRIP AS DESC_PROMO
                    , V.CLNOM AS VENDEDOR
                FROM [' + @DatabaseName + N'].ZooLogic.COMPROBANTEV cab
                INNER JOIN [' + @DatabaseName + N'].ZooLogic.COMPROBANTEVDET det ON det.codigo = cab.codigo
                OUTER APPLY (
                    SELECT TOP 1 x.PROMO, x.CANTIDAD
                    FROM [' + @DatabaseName + N'].ZooLogic.PROMDET x
                    WHERE x.codigo = cab.codigo AND x.NROITEM = det.NROITEM
                    ORDER BY x.PROMO
                ) PD
                LEFT JOIN [' + @DatabaseName + N'].ZooLogic.PROMOS P ON P.CODIGO = PD.PROMO
                LEFT JOIN [' + @DatabaseName + N'].ZooLogic.VEN V ON V.CLCOD = cab.FVEN
                LEFT JOIN [' + @DatabaseName + N'].ZooLogic.COMB COMB ON COMB.COART = FART AND COMB.COCOL = CCOLOR AND COMB.TALLE = det.TALLE
                WHERE [' + @DatabaseName + N'].Funciones.ObtenerIdentificadorDeComprobante(cab.FACTTIPO) IN (''TFC'',''FEN'',''TNC'',''CEN'',''FCV'',''NCV'')
                  AND FFCH >= ''2025-01-01''';
        END;

        IF @Sql = N''
            SET @Sql = @BaseSql;
        ELSE
            SET @Sql = @Sql + N' UNION ALL ' + @BaseSql;

        FETCH NEXT FROM db_cursor INTO @DatabaseName;
    END;

    CLOSE db_cursor;
    DEALLOCATE db_cursor;

    RETURN @Sql;
END;


GO
