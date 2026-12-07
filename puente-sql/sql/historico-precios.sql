/*
 * HISTÓRICO DE PRECIOS (hub: Compras > Histórico de precios). SOLO LECTURA.
 *
 * Las listas de precios se cambian en DRAGONFISH_INDOD con «Modificación de precios»:
 *   ZooLogic.MODPRE      cabecera: NUMERO, FECHA, FECHAVIG (desde cuándo rige), HALTAFW (hora), UALTAFW (usuario), ANULADO
 *   ZooLogic.MODIPRECDET renglones: CODART, CCOLOR, TALLE, CODLISPR (lista), CODPRELIS = precio ANTERIOR, CODPREACT = precio NUEVO
 * (se comprobó con BG234152 LISTA1: alta 0 → 17.999 el 23/11/2023 y 17.999 → 39.999 el 04/12/2026, que es lo que hay en PRECIOAR).
 * Lo mismo que leen las tablas «modificaciones de precios» y «mod precios detallado» del Power BI INDONESIA.
 *
 * Solo renglones donde el precio cambió y modificaciones no anuladas, desde @desde ('YYYY-MM-DD').
 * Resultados:
 *   1) renglones: num, fecha, vig, hora, usr, art, col, tal, lista, ant, nue
 *   2) listas   : lista, nombre (LPRECIO)
 */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

DECLARE @d date = CONVERT(date, @desde, 23);

SELECT m.NUMERO AS num,
       CONVERT(char(10), m.FECHA, 23) AS fecha,
       CONVERT(char(10), m.FECHAVIG, 23) AS vig,
       LEFT(LTRIM(RTRIM(ISNULL(m.HALTAFW, ''))), 5) AS hora,
       LTRIM(RTRIM(ISNULL(m.UALTAFW, ''))) AS usr,
       LTRIM(RTRIM(d.CODART)) AS art,
       LTRIM(RTRIM(ISNULL(d.CCOLOR, ''))) AS col,
       LTRIM(RTRIM(ISNULL(d.TALLE, ''))) AS tal,
       LTRIM(RTRIM(d.CODLISPR)) AS lista,
       ISNULL(d.CODPRELIS, 0) AS ant,
       ISNULL(d.CODPREACT, 0) AS nue
  FROM DRAGONFISH_INDOD.ZooLogic.MODPRE m
  JOIN DRAGONFISH_INDOD.ZooLogic.MODIPRECDET d ON d.CODIGO = m.CODIGO
 WHERE m.FECHA >= @d
   AND ISNULL(m.ANULADO, 0) = 0
   AND ISNULL(d.CODPREACT, 0) <> ISNULL(d.CODPRELIS, 0);

SELECT LTRIM(RTRIM(LPR_NUMERO)) AS lista, LTRIM(RTRIM(LPR_NOMBRE)) AS nombre
  FROM DRAGONFISH_INDOD.ZooLogic.LPRECIO;
