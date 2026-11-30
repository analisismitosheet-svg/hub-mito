/*
 * Funciones de Dragon que el Replicador SQL NO copia (solo trae las tablas ZooLogic.*).
 * Las usan puente-sql/sql/ventas-articulos.sql y analisis-ventas.sql (Chat IA, Análisis ventas)
 * y los bloques (DESKTOP-OA4GU6I) de DWH.dbo.vw_FACT_VENTAS_STOCK.
 * Se crearon a mano en las réplicas el 11/11/2026; cada réplica nueva las necesita.
 *
 * Uso (en DESKTOP-OA4GU6I, cambiando la base):
 *   sqlcmd -S localhost -E -C -d DRAGONFISH_LIBERD -i sql\sqlserver\replica_funciones_dragon.sql
 * Solo crea funciones escalares (no toca datos). Copia de DRAGONFISH_ESPINOD.
 */
IF SCHEMA_ID('Funciones') IS NULL EXEC('CREATE SCHEMA Funciones');
GO
CREATE OR ALTER FUNCTION [Funciones].[padl](@valor sql_variant, @longitud int, @caracter char(1))
RETURNS varchar(254)
AS
BEGIN
    DECLARE @cRetorno varchar(254), @cValor varchar(max);
    SET @cValor = CONVERT(varchar(max), @valor);
    SET @cRetorno = RIGHT(REPLICATE(@caracter, @longitud) + @cValor, @longitud);
    RETURN @cRetorno;
END;
GO
CREATE OR ALTER FUNCTION [Funciones].[ObtenerIdentificadorDeComprobante](@TipoDeComprobante int)
RETURNS varchar(3)
AS
BEGIN
    RETURN CASE @TipoDeComprobante
        WHEN 1 THEN 'FCV' WHEN 2 THEN 'TFC' WHEN 3 THEN 'NCV' WHEN 4 THEN 'NDV'
        WHEN 5 THEN 'TNC' WHEN 6 THEN 'TND' WHEN 8 THEN 'FDC' WHEN 9 THEN 'NDC'
        WHEN 10 THEN 'NCC' WHEN 11 THEN 'RMV' WHEN 12 THEN 'DEV' WHEN 13 THEN 'REC'
        WHEN 23 THEN 'PED' WHEN 25 THEN 'PR1' WHEN 27 THEN 'FEN' WHEN 28 THEN 'CEN'
        WHEN 29 THEN 'DEN' WHEN 30 THEN 'PDC' WHEN 31 THEN 'ODP' WHEN 32 THEN 'CDV'
        WHEN 33 THEN 'FEE' WHEN 35 THEN 'CEE' WHEN 36 THEN 'DEE' WHEN 37 THEN 'PAG'
        WHEN 38 THEN 'PCO' WHEN 39 THEN 'SOC' WHEN 40 THEN 'RDC' WHEN 41 THEN 'CAC'
        WHEN 42 THEN 'REQ' WHEN 43 THEN 'AJU' WHEN 44 THEN 'AJP' WHEN 45 THEN 'CDS'
        WHEN 46 THEN 'DCT' WHEN 47 THEN 'FMX' WHEN 48 THEN 'NCX' WHEN 49 THEN 'NDX'
        WHEN 50 THEN 'COP' WHEN 51 THEN 'FAG' WHEN 52 THEN 'NAG' WHEN 53 THEN 'XAD'
        WHEN 54 THEN 'FEM' WHEN 55 THEN 'CEM' WHEN 56 THEN 'DEM' WHEN 57 THEN 'PRM'
        WHEN 58 THEN 'SEN' WHEN 96 THEN 'AJC' WHEN 98 THEN 'CC' WHEN 99 THEN 'ADC'
        WHEN 999 THEN 'LIQ' WHEN 888 THEN 'COP' ELSE 'XXX'
    END;
END;
GO
CREATE OR ALTER FUNCTION [Funciones].[IdentificadorDeComprobanteParaListado](
    @TipoDeComprobante int,
    @LetraDeComprobante char(1),
    @PuntoDeVenta int,
    @NumeroDeComprobante int
)
RETURNS varchar(26)
AS
BEGIN
    DECLARE @Identificador varchar(26);
    IF @NumeroDeComprobante <> 0
    BEGIN
        SET @Identificador = UPPER(Funciones.ObtenerIdentificadorDeComprobante(@TipoDeComprobante));
        IF COALESCE(@LetraDeComprobante, ' ') != ' '
            SET @Identificador = @Identificador + ' ' + UPPER(LEFT(@LetraDeComprobante, 1)) + ' ';
        ELSE
            SET @Identificador = @Identificador + ' ';
        IF COALESCE(@PuntoDeVenta, 0) != 0
            SET @Identificador = @Identificador + Funciones.padl(@PuntoDeVenta, 4, '0') + '-';
        IF SUBSTRING(@Identificador, LEN(@Identificador), 1) NOT IN (' ', '-')
            SET @Identificador = @Identificador + '';
        SET @Identificador = @Identificador + Funciones.padl(@NumeroDeComprobante, 8, '0');
    END
    ELSE
        SET @Identificador = SPACE(26);
    RETURN @Identificador;
END;
GO
