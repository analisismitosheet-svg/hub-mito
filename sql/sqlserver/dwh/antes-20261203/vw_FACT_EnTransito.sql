USE [DWH]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE OR ALTER VIEW [dbo].[vw_FACT_EnTransito] AS SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_NVOCED' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_NVOCED' AS [Base de datos]
		FROM [DRAGONFISH_NVOCED].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_NVOCED].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_NVOCED].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_MUNOZ' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_MUNOZ' AS [Base de datos]
		FROM [DRAGONFISH_MUNOZ].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_MUNOZ].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_MUNOZ].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CFR9' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CFR9' AS [Base de datos]
		FROM [DRAGONFISH_CFR9].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CFR9].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CFR9].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CFD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CFD' AS [Base de datos]
		FROM [DRAGONFISH_CFD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CFD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CFD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CFD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_BUSTOD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_BUSTOD' AS [Base de datos]
		FROM [DRAGONFISH_BUSTOD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_BUSTOD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_BUSTOD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_WALMARTD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_WALMARTD' AS [Base de datos]
		FROM [DRAGONFISH_WALMARTD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_WALMARTD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_WALMARTD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_VCPD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_VCPD' AS [Base de datos]
		FROM [DRAGONFISH_VCPD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_VCPD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_VCPD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_RUTA9D2' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_RUTA9D2' AS [Base de datos]
		FROM [DRAGONFISH_RUTA9D2].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_RUTA9D2].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_RUTA9D2].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_RIVERAD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_RIVERAD' AS [Base de datos]
		FROM [DRAGONFISH_RIVERAD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_RIVERAD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_RIVERAD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_LIBERD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_LIBERD' AS [Base de datos]
		FROM [DRAGONFISH_LIBERD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_LIBERD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_LIBERD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_9DEJULIO' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_9DEJULIO' AS [Base de datos]
		FROM [DRAGONFISH_9DEJULIO].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_9DEJULIO].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_9DEJULIO].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_GRALPAZ' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_GRALPAZ' AS [Base de datos]
		FROM [DRAGONFISH_GRALPAZ].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_GRALPAZ].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_GRALPAZ].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_ESPINOD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_ESPINOD' AS [Base de datos]
		FROM [DRAGONFISH_ESPINOD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_ESPINOD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_ESPINOD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_DINOD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_DINOD' AS [Base de datos]
		FROM [DRAGONFISH_DINOD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_DINOD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_DINOD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CFRA' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CFRA' AS [Base de datos]
		FROM [DRAGONFISH_CFRA].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CFRA].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CFRA].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_INDOD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_INDOD' AS [Base de datos]
		FROM [DRAGONFISH_INDOD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_INDOD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_INDOD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CENTRALD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CENTRALD' AS [Base de datos]
		FROM [DRAGONFISH_CENTRALD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CENTRALD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CENTRALD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_OUTLETD' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_OUTLETD' AS [Base de datos]
		FROM [DRAGONFISH_OUTLETD].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_OUTLETD].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_OUTLETD].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CFPO' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CFPO' AS [Base de datos]
		FROM [DRAGONFISH_CFPO].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CFPO].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CFPO].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_NVOCED2' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_NVOCED2' AS [Base de datos]
		FROM [DRAGONFISH_NVOCED2].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_NVOCED2].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_NVOCED2].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_9DEJUL2' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_9DEJUL2' AS [Base de datos]
		FROM [DRAGONFISH_9DEJUL2].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_9DEJUL2].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_9DEJUL2].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_NOMED' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_NOMED' AS [Base de datos]
		FROM [DRAGONFISH_NOMED].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_NOMED].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_NOMED].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_MITO' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_MITO' AS [Base de datos]
		FROM [DRAGONFISH_MITO].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_MITO].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_MITO].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_MITO].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_CFR4' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_CFR4' AS [Base de datos]
		FROM [DRAGONFISH_CFR4].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_CFR4].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_CFR4].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)
UNION
SELECT
			MT.CODIGO AS [ID Transito]
			, 'TRANSITO ' + FORMAT(NUMERO, '00000000') AS [Transito]
			, COMPGEN AS [Movimiento]
			, MT.FECTRANS AS [Fecha]
			, CASE
				WHEN CANTI > 0 THEN 'Entrada'
				ELSE 'Salida' END AS [Tipo]
			, ORIGDEST AS [Origen/Destino]
			, MART AS [Art¡culo]
			, DESCRIP AS [Art¡culo descripci¢n]
			, CCOLOR AS [Color]
			, TALLE AS [Talle]
			, CANTI AS [Cantidad]
			, REMITO AS [Remito]
			, GRUPO AS [Grupo]
			, LINEA AS [L¡nea]
			, MAT AS [Material]
			, ARTFAB AS [Proveedor-Marca]
			, CONVERT(VARCHAR(MAX),MOBS) AS [Observaciones]
			, TDES AS [Temporada]
			, 'DRAGONFISH_FABRICA' + ' - ' + MT.CODIGO AS [ID Detalle Transito]
			, 'DRAGONFISH_FABRICA' AS [Base de datos]
		FROM [DRAGONFISH_FABRICA].[ZooLogic].[MTRANS] MT
		INNER JOIN [DRAGONFISH_FABRICA].[ZooLogic].[DETMTRANS] DT ON mt.CODIGO = DT.NUMR
		LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.ART ON MART = ART.ARTCOD
		LEFT JOIN [DRAGONFISH_FABRICA].ZooLogic.TEMPORADA ON ART.ATEMPORADA = TCOD
		WHERE CONVERT(DATE, MT.FECTRANS, 103) >= DATEFROMPARTS(YEAR(DATEADD(YEAR, -1, GETDATE())), 1, 1)

GO
