USE [DWH]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE OR ALTER VIEW vw_DIM_CLIENTE AS SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_NVOCED' AS Tienda
			FROM [DRAGONFISH_NVOCED].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_MUNOZ' AS Tienda
			FROM [DRAGONFISH_MUNOZ].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_CFR9' AS Tienda
			FROM [DRAGONFISH_CFR9].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_CFD' AS Tienda
			FROM [DRAGONFISH_CFD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_BUSTOD' AS Tienda
			FROM [DRAGONFISH_BUSTOD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_WALMARTD' AS Tienda
			FROM [DRAGONFISH_WALMARTD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_VCPD' AS Tienda
			FROM [DRAGONFISH_VCPD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_RUTA9D2' AS Tienda
			FROM [DRAGONFISH_RUTA9D2].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_RIVERAD' AS Tienda
			FROM [DRAGONFISH_RIVERAD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_LIBERD' AS Tienda
			FROM [DRAGONFISH_LIBERD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_9DEJULIO' AS Tienda
			FROM [DRAGONFISH_9DEJULIO].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_GRALPAZ' AS Tienda
			FROM [DRAGONFISH_GRALPAZ].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_POLO52' AS Tienda
			FROM [DRAGONFISH_POLO52].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_ESPINOD' AS Tienda
			FROM [DRAGONFISH_ESPINOD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_DINOD' AS Tienda
			FROM [DRAGONFISH_DINOD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_CFRA' AS Tienda
			FROM [DRAGONFISH_CFRA].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_INDOD' AS Tienda
			FROM [DRAGONFISH_INDOD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_CENTRALD' AS Tienda
			FROM [DRAGONFISH_CENTRALD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_OUTLETD' AS Tienda
			FROM [DRAGONFISH_OUTLETD].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_CFPO' AS Tienda
			FROM [DRAGONFISH_CFPO].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_NVOCED2' AS Tienda
			FROM [DRAGONFISH_NVOCED2].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_9DEJUL2' AS Tienda
			FROM [DRAGONFISH_9DEJUL2].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_TX-POLO' AS Tienda
			FROM [DRAGONFISH_TX-POLO].[ZooLogic].[CLI]
UNION
SELECT [CLCOD] AS ID_Cliente
				, [CLNOM] AS Cliente
				, [CLCUIT] AS CUIT
				, [CLLOC] AS Localidad
				, [CLCP] AS CP
				, [CLLISPREC] AS Lista_Precio
				, 'DRAGONFISH_NOMED' AS Tienda
			FROM [DRAGONFISH_NOMED].[ZooLogic].[CLI]

GO
