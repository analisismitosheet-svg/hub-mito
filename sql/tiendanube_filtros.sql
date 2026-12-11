-- =====================================================
-- VENTAS WEB con filtros (11/12/2026)
-- Ejecutar con: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/tiendanube_filtros.sql
-- Idempotente. Sigue a sql/tiendanube.sql.
--
-- tn_ventas_filtrado(desde, hasta, filtros): el resumen de Ventas web con filtros
--   · del pedido (Tiendanube): estado, provincia, ciudad, tipo y opción de envío, medio y
--     método de pago, cuotas, canal, origen (utm), con/sin cupón, envío gratis o cobrado,
--     estado del envío;
--   · del artículo (maestro public.articulos, como el Reparto manual): MITO/Marcas, proveedor,
--     material, temporada, año, línea, familia, grupo y texto en código/nombre.
-- El artículo sale del nombre del producto en Tiendanube: "… (VS211404)".
-- Con un filtro de artículo, el monto de cada pedido es solo lo de esos artículos
-- (cantidad × precio), no el total del pedido.
-- tn_ventas_lineas(desde, hasta, filtros): los renglones vendidos con su artículo, para el Excel.
-- =====================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.tn_art_de_nombre(p_nombre text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$ SELECT upper(substring(coalesce(p_nombre, '') from '\(([A-Za-z0-9][A-Za-z0-9.\-]*)\)\s*$')) $$;

CREATE INDEX IF NOT EXISTS tn_pedidos_items_pedido_idx ON public.tn_pedidos_items (pedido_id);

-- Arma los renglones y pedidos del rango que pasan los filtros. La usan las dos RPC.
-- Devuelve una fila por renglón que pasa los filtros de artículo (o todos, sin filtro de artículo).
CREATE OR REPLACE FUNCTION private.tn_filtrar(p_desde date, p_hasta date, p_f jsonb)
RETURNS TABLE (pedido_id bigint, linea integer, cumple_pedido boolean, cumple_estado boolean)
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  f jsonb := coalesce(p_f, '{}'::jsonb);
BEGIN
  RETURN QUERY
  WITH p AS (
    SELECT x.*,
      (x.estado_pago = 'paid' AND coalesce(x.estado, '') <> 'cancelled') AS vendido
    FROM public.tn_pedidos x
    WHERE x.creado_at >= (p_desde::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
      AND x.creado_at <  ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
  ), l AS (
    SELECT i.pedido_id, i.linea, i.nombre, i.sku, a.*
    FROM p JOIN public.tn_pedidos_items i ON i.pedido_id = p.id
    LEFT JOIN public.articulos a ON a.id_art = private.tn_art_de_nombre(i.nombre)
  )
  SELECT l.pedido_id, l.linea,
    -- filtros del pedido
    (    private.tn_en(f, 'provincia', coalesce(p.provincia, 'Sin dato'))
     AND private.tn_en(f, 'ciudad', coalesce(p.ciudad, 'Sin dato'))
     AND private.tn_en(f, 'envio_tipo', coalesce(p.envio_tipo, 'Sin dato'))
     AND private.tn_en(f, 'envio_opcion', coalesce(p.envio_opcion, 'Sin dato'))
     AND private.tn_en(f, 'estado_envio', coalesce(p.estado_envio, 'Sin dato'))
     AND private.tn_en(f, 'medio_pago', coalesce(p.medio_pago, 'Sin dato'))
     AND private.tn_en(f, 'metodo_pago', coalesce(p.metodo_pago, 'Sin dato'))
     AND private.tn_en(f, 'cuotas', coalesce(p.cuotas::text, 'Sin dato'))
     AND private.tn_en(f, 'canal', coalesce(p.canal, 'Sin dato'))
     AND private.tn_en(f, 'utm', coalesce(p.utm_source, 'Directo / sin dato'))
     AND (coalesce(f->>'cupon', '') = '' OR (f->>'cupon' = 'con') = (p.cupon IS NOT NULL))
     AND (coalesce(f->>'costo_envio', '') = '' OR (f->>'costo_envio' = 'gratis') = (coalesce(p.envio, 0) = 0))
    ),
    CASE coalesce(f->>'estado', 'vendidos')
      WHEN 'vendidos' THEN p.vendido
      WHEN 'pendientes' THEN p.estado_pago IN ('pending', 'authorized') AND coalesce(p.estado, '') <> 'cancelled'
      WHEN 'cancelados' THEN p.estado = 'cancelled'
      ELSE true
    END
  FROM l JOIN p ON p.id = l.pedido_id
  WHERE private.tn_en(f, 'prov', coalesce(l.id_prov, 'Sin dato'))
    AND private.tn_en(f, 'mat', coalesce(l.id_material, 'Sin dato'))
    AND private.tn_en(f, 'temp', coalesce(l.id_temporada, 'Sin dato'))
    AND private.tn_en(f, 'anio', coalesce(l.anio::text, 'Sin dato'))
    AND private.tn_en(f, 'linea', coalesce(l.id_linea, 'Sin dato'))
    AND private.tn_en(f, 'flia', coalesce(l.id_flia, 'Sin dato'))
    AND private.tn_en(f, 'grupo', coalesce(l.id_grupo, 'Sin dato'))
    AND (coalesce(f->>'origen', '') = ''
         OR (f->>'origen' = 'MITO') = (upper(coalesce(l.id_prov, '')) LIKE 'MO%'))
    AND (coalesce(trim(f->>'art'), '') = ''
         OR NOT EXISTS (
           SELECT 1 FROM regexp_split_to_table(upper(trim(f->>'art')), '\s+') w
           WHERE w <> '' AND position(w IN upper(coalesce(l.nombre, '') || ' ' || coalesce(l.sku, '') || ' ' || coalesce(l.descripcion, ''))) = 0));
END;
$$;

-- ¿el valor está en la lista del filtro? (lista vacía o ausente = todos)
CREATE OR REPLACE FUNCTION private.tn_en(p_f jsonb, p_clave text, p_valor text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN jsonb_typeof(p_f->p_clave) = 'array' AND jsonb_array_length(p_f->p_clave) > 0
              THEN (p_f->p_clave) ? p_valor ELSE true END
$$;

-- ¿hay algún filtro de artículo?
CREATE OR REPLACE FUNCTION private.tn_hay_filtro_art(p_f jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(ARRAY['prov','mat','temp','anio','linea','flia','grupo']) k
                 WHERE jsonb_typeof(p_f->k) = 'array' AND jsonb_array_length(p_f->k) > 0)
      OR coalesce(p_f->>'origen', '') <> '' OR coalesce(trim(p_f->>'art'), '') <> ''
$$;

CREATE OR REPLACE FUNCTION public.tn_ventas_filtrado(p_desde date, p_hasta date, p_filtros jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_art boolean;
BEGIN
  IF NOT private.tengo_permiso('tiendanube.view') THEN
    RAISE EXCEPTION 'Sin permiso para ver las ventas web' USING ERRCODE = '42501';
  END IF;
  IF p_hasta < p_desde OR p_hasta - p_desde > 400 THEN
    RAISE EXCEPTION 'Rango inválido (máximo 400 días)' USING ERRCODE = '22023';
  END IF;
  IF length(f::text) > 20000 THEN
    RAISE EXCEPTION 'Filtros demasiado grandes' USING ERRCODE = '22023';
  END IF;
  v_art := private.tn_hay_filtro_art(f);

  WITH fl AS (SELECT * FROM private.tn_filtrar(p_desde, p_hasta, f) WHERE cumple_pedido),
  -- renglones que cuentan (pasan artículo + pedido), con su artículo
  lin AS (
    SELECT fl.pedido_id, fl.cumple_estado, i.nombre, i.sku, i.cantidad, i.precio,
           coalesce(i.cantidad, 0) * coalesce(i.precio, 0) AS importe,
           a.id_prov, a.id_material, a.id_temporada, a.anio, a.id_linea, a.id_flia, a.id_grupo
    FROM fl JOIN public.tn_pedidos_items i ON i.pedido_id = fl.pedido_id AND i.linea = fl.linea
    LEFT JOIN public.articulos a ON a.id_art = private.tn_art_de_nombre(i.nombre)
  ),
  -- pedidos que pasan los filtros (sin mirar el estado), con el monto que cuenta
  pf AS (
    SELECT p.*, (p.creado_at AT TIME ZONE 'America/Argentina/Cordoba')::date AS dia,
           CASE WHEN v_art THEN x.importe ELSE p.total END AS monto,
           CASE WHEN v_art THEN x.uds ELSE p.unidades END AS uds,
           x.cumple_estado
    FROM (SELECT pedido_id, bool_or(cumple_estado) cumple_estado, sum(importe) importe, sum(cantidad) uds FROM lin GROUP BY pedido_id) x
    JOIN public.tn_pedidos p ON p.id = x.pedido_id
  ),
  ven AS (SELECT * FROM pf WHERE cumple_estado),
  linv AS (SELECT * FROM lin WHERE cumple_estado),
  -- todo el rango sin filtros, para armar las listas de los desplegables
  todo AS (
    SELECT * FROM public.tn_pedidos x
    WHERE x.creado_at >= (p_desde::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
      AND x.creado_at <  ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
  ),
  todo_art AS (
    SELECT a.* FROM todo JOIN public.tn_pedidos_items i ON i.pedido_id = todo.id
    LEFT JOIN public.articulos a ON a.id_art = private.tn_art_de_nombre(i.nombre)
  )
  SELECT jsonb_build_object(
    'filtro_articulo', v_art,
    'totales', (SELECT jsonb_build_object(
        'pedidos', (SELECT count(*) FROM pf),
        'vendidos', count(*),
        'facturado', coalesce(sum(monto), 0),
        'unidades', coalesce(sum(uds), 0),
        'envios', coalesce(sum(envio), 0),
        'descuentos', coalesce(sum(descuento), 0),
        'envio_gratis', count(*) FILTER (WHERE coalesce(envio, 0) = 0 AND envio_tipo = 'ship'),
        'con_envio', count(*) FILTER (WHERE envio_tipo = 'ship'),
        'retiros', count(*) FILTER (WHERE envio_tipo = 'pickup'),
        'con_cupon', count(*) FILTER (WHERE cupon IS NOT NULL),
        'clientes', count(DISTINCT upper(trim(cliente))),
        'provincias', count(DISTINCT provincia),
        'pendientes', (SELECT count(*) FROM pf WHERE estado_pago IN ('pending', 'authorized') AND coalesce(estado, '') <> 'cancelled'),
        'cancelados', (SELECT count(*) FROM pf WHERE estado = 'cancelled')) FROM ven),
    'por_dia', coalesce((SELECT jsonb_agg(jsonb_build_object('dia', dia, 'pedidos', n, 'facturado', t) ORDER BY dia)
        FROM (SELECT dia, count(*) n, sum(monto) t FROM ven GROUP BY dia) d), '[]'::jsonb),
    'por_hora', coalesce((SELECT jsonb_agg(jsonb_build_object('nombre', h, 'pedidos', n, 'facturado', t) ORDER BY h)
        FROM (SELECT extract(hour FROM creado_at AT TIME ZONE 'America/Argentina/Cordoba')::int h, count(*) n, sum(monto) t FROM ven GROUP BY 1) d), '[]'::jsonb),
    'por_dia_semana', coalesce((SELECT jsonb_agg(jsonb_build_object('nombre', h, 'pedidos', n, 'facturado', t) ORDER BY h)
        FROM (SELECT extract(isodow FROM creado_at AT TIME ZONE 'America/Argentina/Cordoba')::int h, count(*) n, sum(monto) t FROM ven GROUP BY 1) d), '[]'::jsonb),
    'por_medio', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(medio_pago, 'Sin dato'), monto)) FROM ven)),
    'por_metodo', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(metodo_pago, 'Sin dato'), monto)) FROM ven)),
    'por_cuotas', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(cuotas::text, 'Sin dato'), monto)) FROM ven)),
    'por_envio', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(envio_opcion, 'Sin dato'), monto)) FROM ven)),
    'por_envio_tipo', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(envio_tipo, 'Sin dato'), monto)) FROM ven)),
    'por_estado_envio', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(estado_envio, 'Sin dato'), monto)) FROM ven)),
    'por_provincia', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(provincia, 'Sin dato'), monto)) FROM ven)),
    'por_ciudad', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(ciudad, 'Sin dato') || coalesce(' (' || provincia || ')', ''), monto)) FROM ven)),
    'por_canal', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(canal, 'Sin dato'), monto)) FROM ven)),
    'por_utm', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(coalesce(utm_source, 'Directo / sin dato'), monto)) FROM ven)),
    'por_cupon', private.tn_grupo((SELECT jsonb_agg(jsonb_build_array(cupon, monto)) FROM ven WHERE cupon IS NOT NULL)),
    -- por artículo (unidades y $ de los renglones)
    'por_prov', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_prov, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'por_linea', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_linea, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'por_grupo', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_grupo, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'por_mat', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_material, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'por_temp', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_temporada, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'por_flia', private.tn_grupo_art((SELECT jsonb_agg(jsonb_build_array(coalesce(id_flia, 'Sin dato'), importe, cantidad, pedido_id)) FROM linv)),
    'top_productos', coalesce((SELECT jsonb_agg(jsonb_build_object('nombre', nombre, 'sku', sku, 'unidades', u, 'facturado', t) ORDER BY u DESC)
        FROM (SELECT nombre, min(sku) sku, sum(cantidad) u, sum(importe) t
              FROM linv GROUP BY nombre ORDER BY sum(cantidad) DESC LIMIT 50) d), '[]'::jsonb),
    'pedidos', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id', id, 'numero', numero, 'creado_at', creado_at, 'estado', estado, 'estado_pago', estado_pago,
          'estado_envio', estado_envio, 'total', total, 'monto', monto, 'envio', envio, 'medio_pago', medio_pago,
          'metodo_pago', metodo_pago, 'cuotas', cuotas, 'envio_tipo', envio_tipo, 'envio_opcion', envio_opcion,
          'canal', canal, 'utm_source', utm_source, 'cupon', cupon, 'cliente', cliente, 'provincia', provincia,
          'ciudad', ciudad, 'unidades', uds) ORDER BY creado_at DESC)
        FROM (SELECT * FROM ven ORDER BY creado_at DESC LIMIT 2000) d), '[]'::jsonb),
    -- listas de los desplegables: lo que hay en el rango (sin filtros)
    'opciones', jsonb_build_object(
      'provincia', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(provincia, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'ciudad', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(ciudad, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'envio_tipo', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(envio_tipo, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'envio_opcion', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(envio_opcion, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'estado_envio', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(estado_envio, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'medio_pago', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(medio_pago, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'metodo_pago', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(metodo_pago, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'cuotas', (SELECT coalesce(jsonb_agg(k ORDER BY c), '[]') FROM (SELECT coalesce(cuotas::text, 'Sin dato') k, coalesce(cuotas, 999) c FROM todo GROUP BY 1, 2) d),
      'canal', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(canal, 'Sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'utm', (SELECT coalesce(jsonb_agg(k ORDER BY n DESC), '[]') FROM (SELECT coalesce(utm_source, 'Directo / sin dato') k, count(*) n FROM todo GROUP BY 1) d),
      'prov', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_prov, 'Sin dato') k FROM todo_art) d),
      'mat', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_material, 'Sin dato') k FROM todo_art) d),
      'temp', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_temporada, 'Sin dato') k FROM todo_art) d),
      'anio', (SELECT coalesce(jsonb_agg(k ORDER BY k DESC), '[]') FROM (SELECT DISTINCT coalesce(anio::text, 'Sin dato') k FROM todo_art) d),
      'linea', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_linea, 'Sin dato') k FROM todo_art) d),
      'flia', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_flia, 'Sin dato') k FROM todo_art) d),
      'grupo', (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]') FROM (SELECT DISTINCT coalesce(id_grupo, 'Sin dato') k FROM todo_art) d))
  ) INTO v;
  RETURN v;
END;
$$;

-- [[nombre, monto], …] -> [{nombre, pedidos, facturado}] ordenado por facturado
CREATE OR REPLACE FUNCTION private.tn_grupo(p jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('nombre', k, 'pedidos', n, 'facturado', t) ORDER BY t DESC NULLS LAST, n DESC), '[]'::jsonb)
  FROM (SELECT e->>0 k, count(*) n, sum((e->>1)::numeric) t FROM jsonb_array_elements(coalesce(p, '[]'::jsonb)) e GROUP BY 1) d
$$;

-- [[nombre, importe, cantidad, pedido], …] -> [{nombre, pedidos, unidades, facturado}]
CREATE OR REPLACE FUNCTION private.tn_grupo_art(p jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('nombre', k, 'pedidos', n, 'unidades', u, 'facturado', t) ORDER BY t DESC NULLS LAST), '[]'::jsonb)
  FROM (SELECT e->>0 k, count(DISTINCT e->>3) n, sum((e->>2)::numeric) u, sum((e->>1)::numeric) t
        FROM jsonb_array_elements(coalesce(p, '[]'::jsonb)) e GROUP BY 1) d
$$;

-- Renglones vendidos que pasan los filtros, con el artículo del maestro (Excel)
CREATE OR REPLACE FUNCTION public.tn_ventas_lineas(p_desde date, p_hasta date, p_filtros jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT private.tengo_permiso('tiendanube.view') THEN
    RAISE EXCEPTION 'Sin permiso para ver las ventas web' USING ERRCODE = '42501';
  END IF;
  IF p_hasta < p_desde OR p_hasta - p_desde > 400 THEN
    RAISE EXCEPTION 'Rango inválido (máximo 400 días)' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_array(
      p.numero, p.creado_at, p.cliente, p.provincia, p.ciudad, p.envio_opcion, p.medio_pago,
      i.sku, i.nombre, i.variante, i.cantidad, i.precio,
      a.id_art, a.id_prov, a.id_linea, a.id_grupo, a.id_material, a.id_temporada, a.anio, a.id_flia, a.descripcion)
      ORDER BY p.creado_at, i.linea), '[]'::jsonb)
    INTO v
  FROM private.tn_filtrar(p_desde, p_hasta, coalesce(p_filtros, '{}'::jsonb)) fl
  JOIN public.tn_pedidos p ON p.id = fl.pedido_id
  JOIN public.tn_pedidos_items i ON i.pedido_id = fl.pedido_id AND i.linea = fl.linea
  LEFT JOIN public.articulos a ON a.id_art = private.tn_art_de_nombre(i.nombre)
  WHERE fl.cumple_pedido AND fl.cumple_estado;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.tn_ventas_filtrado(date, date, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tn_ventas_lineas(date, date, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_ventas_filtrado(date, date, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tn_ventas_lineas(date, date, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.tn_filtrar(date, date, jsonb) FROM PUBLIC;

COMMIT;
