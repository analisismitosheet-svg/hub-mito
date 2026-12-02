-- Corrección 02/12/2026: con "invertir flecha" vacío (null) el contador tomaba TODO cruce de la
-- línea como entrada (salir también). Ruta 9 venía así desde el 25/09/2026 y CF Paseo Rivera IP
-- desde el 01/12. El arreglo del contador (commit d3371ec) entró a las 11:24 del 02/12; el tramo de
-- las 11:15 quedó mezclado y no se toca.
--
-- Cada persona cruzaba 2 veces (entrar y salir): entradas reales ≈ la mitad, el resto eran salidas.
--   entradas  = mitad (redondeo alternado por tramo para no inflar el total)
--   salidas   = el resto
--   nuevos    = los primeros en verse (no más que las entradas); reingresos = lo que falta
--               (casi todos los "reingresos" eran la misma persona saliendo)
--   grupos    = proporcional a las entradas
-- Respaldo de las filas originales en private.contador_visitas_resp_20261202.

CREATE TABLE IF NOT EXISTS private.contador_visitas_resp_20261202 AS
SELECT * FROM public.contador_visitas
WHERE camara IN ('Ruta 9 Puerta', 'Captain Fin Paseo Rivera IP')
  AND salidas = 0 AND entradas > 0
  AND desde < '2026-12-02 14:15:00+00';

UPDATE public.contador_visitas v
SET entradas   = c.ent,
    salidas    = v.entradas - c.ent,
    nuevos     = LEAST(v.nuevos, c.ent),
    reingresos = c.ent - LEAST(v.nuevos, c.ent),
    grupos     = LEAST(c.ent, ROUND(v.grupos::numeric * c.ent / v.entradas)::int),
    updated_at = now()
FROM (
  SELECT local, camara, desde,
         (entradas + ((EXTRACT(EPOCH FROM desde)::bigint / 900) % 2)::int) / 2 AS ent
  FROM private.contador_visitas_resp_20261202
) c
WHERE v.local = c.local AND v.camara = c.camara AND v.desde = c.desde
  AND v.salidas = 0 AND v.entradas > 0;
