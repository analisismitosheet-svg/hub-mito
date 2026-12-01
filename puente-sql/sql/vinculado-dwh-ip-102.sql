-- Servidor vinculado DESKTOP-OA4GU6I en el SQL 192.168.0.222 (lo usa DWH.dbo.vw_FACT_VENTAS_STOCK
-- con OPENQUERY para leer las bases de la PC del puente).
-- El 01/12/2026 la PC del puente pasó de 192.168.0.118 a 192.168.0.102 y el vinculado quedó
-- apuntando a la IP vieja: la repo diaria y la cascada fallaron con «TCP Provider ... no respondió».
-- sp_setnetname no sirve (el vinculado es proveedor MSOLEDBSQL, no tipo «SQL Server»): hay que
-- borrarlo y crearlo de nuevo. Es solo la definición del vinculado, no toca datos.
--
-- Correr en SSMS conectado a 192.168.0.222,50021, base master.
-- Reemplazar <CLAVE_DWH_MITO> por la clave del login dwh_mito del SQL de la PC del puente
-- (DESKTOP-OA4GU6I). Si nadie la tiene, primero en el SQL de la PC del puente:
--   ALTER LOGIN dwh_mito WITH PASSWORD = '<CLAVE_NUEVA>';
-- (el login se creó el 11/11/2026 solo para este vinculado) y usar esa misma acá.

USE master;
GO
EXEC sp_dropserver @server = N'DESKTOP-OA4GU6I', @droplogins = 'droplogins';
GO
EXEC sp_addlinkedserver
     @server     = N'DESKTOP-OA4GU6I',
     @srvproduct = N'',
     @provider   = N'MSOLEDBSQL',
     @datasrc    = N'tcp:192.168.0.102,1433';
GO
EXEC sp_addlinkedsrvlogin
     @rmtsrvname = N'DESKTOP-OA4GU6I',
     @useself    = N'False',
     @locallogin = NULL,
     @rmtuser    = N'dwh_mito',
     @rmtpassword = N'<CLAVE_DWH_MITO>';
GO
-- Mismas opciones que tenía (data access sí, rpc out no, collation remota)
EXEC sp_serveroption N'DESKTOP-OA4GU6I', 'data access', 'true';
EXEC sp_serveroption N'DESKTOP-OA4GU6I', 'rpc out', 'false';
EXEC sp_serveroption N'DESKTOP-OA4GU6I', 'use remote collation', 'true';
GO
-- Prueba: tiene que devolver una fila
SELECT TOP 1 * FROM OPENQUERY([DESKTOP-OA4GU6I], 'SELECT TOP 1 COART FROM [DRAGONFISH_9DEJUL2].ZooLogic.COMB');
