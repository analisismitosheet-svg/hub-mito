USE [DWH]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE OR ALTER VIEW vw_FACT_ARQUEO AS 
        
SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_9DEJUL2' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_9DEJUL2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_9DEJUL2',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_9DEJUL2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_9DEJULIO' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_9DEJULIO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_9DEJULIO',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_9DEJULIO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_BUSTOD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_BUSTOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_BUSTOD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_BUSTOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CENTRALD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CENTRALD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CENTRALD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CENTRALD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CFD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CFD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CFD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CFD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CFPO' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CFPO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CFPO',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CFPO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CFR4' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CFR4].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CFR4',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CFR4].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CFR9' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CFR9].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CFR9',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CFR9].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_CFRA' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_CFRA].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_CFRA',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_CFRA].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_DINOD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_DINOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_DINOD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_DINOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_ESPINOD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_ESPINOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_ESPINOD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_ESPINOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_FABRICA' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_FABRICA].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_FABRICA',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_FABRICA].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_GRALPAZ' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_GRALPAZ].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_GRALPAZ',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_GRALPAZ].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_INDO' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_INDO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_INDO',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_INDO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_INDOD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_INDOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_INDOD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_INDOD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_LIBERD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_LIBERD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_LIBERD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_LIBERD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_MUNOZ' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_MUNOZ].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_MUNOZ',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_MUNOZ].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_NOMED' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_NOMED].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_NOMED',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_NOMED].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_NVOCED' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_NVOCED].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_NVOCED',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_NVOCED].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_NVOCED2' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_NVOCED2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_NVOCED2',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_NVOCED2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_OUTLETD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_OUTLETD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_OUTLETD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_OUTLETD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_RIVERAD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_RIVERAD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_RIVERAD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_RIVERAD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_RUTA9D2' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_RUTA9D2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_RUTA9D2',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_RUTA9D2].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_TX-POLO' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_TX-POLO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_TX-POLO',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_TX-POLO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_VCPD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_VCPD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_VCPD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_VCPD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_WALMARTD' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_WALMARTD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_WALMARTD',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_WALMARTD].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_POLO52' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_POLO52].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_POLO52',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_POLO52].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'DETALLE' AS SECCION,
            ARQ.CAJA,
            ARQ.FALTAFW AS FECHA,
            ARQ.HALTAFW AS HORA,
            ARQ.FALTAFW + ARQ.HALTAFW AS FECHA_HORA,
            ARQ.NUMERO AS ARQUEO,
            ARQ.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            MONEDADEN AS DIVISA,
            AED.NROITEM AS ORDEN,
            TIPO,
            DESCRI AS VALOR,
            VALORDEN AS MONTO,
            CANT AS CANTIDAD,
            TOT AS TOTAL,
            'DRAGONFISH_MITO' AS TIENDA,
            NULL AS ARQUEO_ESTIMADO,
            NULL AS ARQUEO_EFECTIVO,
            NULL AS DIFERENCIA_ARQUEO
        FROM [DRAGONFISH_MITO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.ARQEFECTDET AED 
               ON AED.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

UNION ALL

SELECT 
            'CABECERA',
            ARQ.CAJA,
            ARQ.FALTAFW,
            ARQ.HALTAFW,
            ARQ.FALTAFW + ARQ.HALTAFW,
            ARQ.NUMERO,
            ARQ.VENDEDOR,
            V.CLNOM,
            AGRUPA,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            NULL,
            'DRAGONFISH_MITO',
            TOTGRUPO,
            ARQEFEC,
            DIFGRUPO
        FROM [DRAGONFISH_MITO].ZooLogic.ARQCAJA ARQ
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.VEN V 
               ON ARQ.VENDEDOR = V.CLCOD
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.ARQTOTDET ATD 
               ON ATD.CODIGO = ARQ.CODIGO
        WHERE ARQ.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)

GO
