USE [DWH]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE OR ALTER VIEW vw_FACT_COMPROBANTES_CAJA AS 
        
SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_9DEJUL2' AS TIENDA
        FROM [DRAGONFISH_9DEJUL2].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_9DEJULIO' AS TIENDA
        FROM [DRAGONFISH_9DEJULIO].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_BUSTOD' AS TIENDA
        FROM [DRAGONFISH_BUSTOD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CENTRALD' AS TIENDA
        FROM [DRAGONFISH_CENTRALD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CFD' AS TIENDA
        FROM [DRAGONFISH_CFD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CFD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CFPO' AS TIENDA
        FROM [DRAGONFISH_CFPO].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CFR4' AS TIENDA
        FROM [DRAGONFISH_CFR4].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CFR9' AS TIENDA
        FROM [DRAGONFISH_CFR9].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_CFRA' AS TIENDA
        FROM [DRAGONFISH_CFRA].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_DINOD' AS TIENDA
        FROM [DRAGONFISH_DINOD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_ESPINOD' AS TIENDA
        FROM [DRAGONFISH_ESPINOD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_FABRICA' AS TIENDA
        FROM [DRAGONFISH_FABRICA].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_GRALPAZ' AS TIENDA
        FROM [DRAGONFISH_GRALPAZ].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_INDO' AS TIENDA
        FROM [DRAGONFISH_INDO].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_INDO].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_INDOD' AS TIENDA
        FROM [DRAGONFISH_INDOD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_LIBERD' AS TIENDA
        FROM [DRAGONFISH_LIBERD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_MUNOZ' AS TIENDA
        FROM [DRAGONFISH_MUNOZ].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_NOMED' AS TIENDA
        FROM [DRAGONFISH_NOMED].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_NVOCED' AS TIENDA
        FROM [DRAGONFISH_NVOCED].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_NVOCED2' AS TIENDA
        FROM [DRAGONFISH_NVOCED2].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_OUTLETD' AS TIENDA
        FROM [DRAGONFISH_OUTLETD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_RIVERAD' AS TIENDA
        FROM [DRAGONFISH_RIVERAD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_RUTA9D2' AS TIENDA
        FROM [DRAGONFISH_RUTA9D2].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_TX-POLO' AS TIENDA
        FROM [DRAGONFISH_TX-POLO].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_TX-POLO].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_VCPD' AS TIENDA
        FROM [DRAGONFISH_VCPD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_WALMARTD' AS TIENDA
        FROM [DRAGONFISH_WALMARTD].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_POLO52' AS TIENDA
        FROM [DRAGONFISH_POLO52].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_POLO52].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

UNION ALL

SELECT 
            CC.CAJAORIG AS CAJA,
            CC.FALTAFW AS FECHA,
            CC.HALTAFW AS HORA,
            CC.NUMERO AS NRO_COMP_CAJA,
            CC.VENDEDOR AS ID_VENDEDOR,
            V.CLNOM AS VENDEDOR,
            CASE CC.TIPO
                WHEN 1 THEN 'Entrada'
                WHEN 2 THEN 'Salida'
            END AS TIPO,
            CCD.CTOTAL * SIGNOMOV AS TOTAL,
            CCD.DESCRIP AS TIPO_PAGO,
            CON.DESCRIP AS CONCEPTO,
            CONVERT(VARCHAR(MAX), CC.COBS) AS OBSERVACIONES,
            CASE
                WHEN CONVERT(VARCHAR, CC.ZADSFW) <> ''
                THEN CONVERT(
                        INT,
                        RIGHT(
                            CONVERT(VARCHAR, CC.ZADSFW),
                            LEN(CONVERT(VARCHAR, CC.ZADSFW)) 
                            - LEN('Arqueo de caja Nø:_ ')
                        )
                     )
                ELSE NULL
            END AS ARQUEO,
            'DRAGONFISH_MITO' AS TIENDA
        FROM [DRAGONFISH_MITO].ZooLogic.COMCAJ CC
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.COMPCAJADET CCD 
               ON CC.CODIGO = CCD.CODDETVAL
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.CONCECAJA CON 
               ON CON.CODIGO = CC.CONCEPTO
        LEFT JOIN [DRAGONFISH_MITO].ZooLogic.VEN V 
               ON CC.VENDEDOR = V.CLCOD
        WHERE CC.FALTAFW >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -2, GETDATE())), 1, 1)
          AND CON.CODIGO <> 'CCC'

GO
