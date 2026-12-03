-- =====================================================
-- VENTAS WEB · Cruce con Dragon: pedido Tiendanube -> remito R 0001 -> factura B/A 0039
-- Ejecutar con: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/tiendanube_cruce.sql
-- Idempotente. Requiere sql/tiendanube.sql.
--
-- En Dragon (base DRAGONFISH_9DEJUL2, réplica en la PC central) cada pedido de la
-- tienda entra como operación e-commerce (ZooLogic.OPECOM, NUMERO = número del pedido)
-- y genera solo un remito R 0001-xxxxx (el texto de ZADSFW lo nombra). La factura del
-- punto de venta 39 (web) se hace sobre ese remito: su detalle lo apunta en
-- AFETIPOCOM = 11 / AFEPTOVEN = 1 / AFENUMCOM. En las observaciones de la factura va
-- además el número de operación de GOcuotas / Mercado Pago (= gateway_id del pedido).
--
-- Lo copia puente-sql/scripts/sync-tiendanube.js después de los pedidos (misma tarea,
-- cada 20 min): tn_dragon_ops + tn_dragon_comprobantes. Solo lectura del SQL Server.
-- La pantalla (Ventas web → pestaña Cruce con Dragon) lee la RPC tn_cruce_dragon.
-- =====================================================

BEGIN;

-- Número de operación del medio de pago (gateway_id): une la factura por sus observaciones
ALTER TABLE public.tn_pedidos ADD COLUMN IF NOT EXISTS pago_id text;
CREATE INDEX IF NOT EXISTS tn_pedidos_pago_id_idx ON public.tn_pedidos (pago_id) WHERE pago_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tn_pedidos_numero_idx ON public.tn_pedidos (numero);
CREATE INDEX IF NOT EXISTS tn_pedidos_pagado_idx ON public.tn_pedidos (pagado_at DESC);

-- Operaciones e-commerce de Dragon (una por pedido de la tienda)
CREATE TABLE IF NOT EXISTS public.tn_dragon_ops (
  pedido     integer PRIMARY KEY,           -- número del pedido de Tiendanube
  fecha      date,                          -- cuándo entró a Dragon
  hora       text,
  remito     integer,                       -- remito R 0001 que dice haber generado (null = no generó)
  sync_at    timestamptz NOT NULL DEFAULT now()
);

-- Remitos R 0001 de la tienda y facturas / notas de crédito del punto de venta 39
CREATE TABLE IF NOT EXISTS public.tn_dragon_comprobantes (
  codigo     text PRIMARY KEY,              -- CODIGO del comprobante en Dragon
  tipo       text NOT NULL CHECK (tipo IN ('remito', 'factura', 'nc')),
  letra      text,
  pv         integer NOT NULL,
  numero     integer NOT NULL,
  fecha      date NOT NULL,
  hora       text,
  total      numeric NOT NULL DEFAULT 0,    -- siempre positivo (la NC resta en el cruce)
  unidades   numeric,
  anulado    boolean NOT NULL DEFAULT false,
  cliente    text,
  remito     integer,                       -- factura / NC: remito R 0001 que factura
  ref_pago   text,                          -- factura / NC: número de operación de las observaciones
  sync_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tn_dragon_comp_num_idx ON public.tn_dragon_comprobantes (tipo, pv, numero);
CREATE INDEX IF NOT EXISTS tn_dragon_comp_remito_idx ON public.tn_dragon_comprobantes (remito) WHERE remito IS NOT NULL;
CREATE INDEX IF NOT EXISTS tn_dragon_comp_ref_idx ON public.tn_dragon_comprobantes (ref_pago) WHERE ref_pago IS NOT NULL;
CREATE INDEX IF NOT EXISTS tn_dragon_comp_fecha_idx ON public.tn_dragon_comprobantes (fecha);

CREATE TABLE IF NOT EXISTS public.tn_dragon_sync (
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ultima_at  timestamptz,
  ops        integer,
  comprobantes integer,
  desde      date
);

ALTER TABLE public.tn_dragon_ops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tn_dragon_comprobantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tn_dragon_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tn_dragon_ops, public.tn_dragon_comprobantes, public.tn_dragon_sync FROM anon, authenticated;
GRANT SELECT ON public.tn_dragon_sync TO authenticated;
DROP POLICY IF EXISTS tn_dragon_sync_ver ON public.tn_dragon_sync;
CREATE POLICY tn_dragon_sync_ver ON public.tn_dragon_sync FOR SELECT TO authenticated
  USING ((SELECT private.tengo_permiso('tiendanube.view')));

-- Circuito de estados de Tiendanube para los retiros en un local (puente-sql/scripts/tn-estados.js,
-- tarea «MITO - Estados Tiendanube» cada 1 min). Una fila por pedido de la ventana (21 días):
-- nivel 0 sin factura · 1 en preparación · 2 en traslado · 3 listo para retirar · 4 entregado
CREATE TABLE IF NOT EXISTS public.tn_estados (
  pedido     integer PRIMARY KEY,           -- número del pedido de Tiendanube
  base       text,                          -- base de Transporte del local de retiro
  nivel      smallint NOT NULL DEFAULT 0,
  evento     text,                          -- último paso: Factura Dragon / Escaneo 9 de Julio / ...
  quien      text,                          -- usuario de Transporte que escaneó
  evento_at  timestamptz,
  sync_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.tn_estados_sync (
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ultima_at  timestamptz,
  cambios    integer
);
-- Desde cuándo está en el nivel actual (para «En este estado hace» y los demorados)
ALTER TABLE public.tn_estados ADD COLUMN IF NOT EXISTS desde timestamptz;
-- Movimientos de cada pedido (pago, factura, escaneos de Transporte, recepción, marcado a mano).
-- nivel: al que lleva el evento (NULL = informativo: pago, escaneo en 9 de Julio)
CREATE TABLE IF NOT EXISTS public.tn_estados_eventos (
  pedido  integer NOT NULL,
  at      timestamptz NOT NULL,
  evento  text NOT NULL,
  nivel   smallint,
  quien   text,
  detalle text,
  PRIMARY KEY (pedido, at, evento)
);
ALTER TABLE public.tn_estados_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tn_estados_eventos FROM anon, authenticated;
ALTER TABLE public.tn_estados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tn_estados_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tn_estados, public.tn_estados_sync FROM anon, authenticated;

-- Carga de la PC central: reemplaza la ventana completa y escribe solo lo que cambió
DROP FUNCTION IF EXISTS public.tn_estados_sync_lote(text, jsonb, integer);
-- p_eventos NULL = no toca los movimientos (versión vieja del script)
CREATE OR REPLACE FUNCTION public.tn_estados_sync_lote(p_token text, p_filas jsonb, p_cambios integer, p_eventos jsonb DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_n integer;
BEGIN
  IF NOT private.clave_sync_ok('puente', p_token) THEN
    RAISE EXCEPTION 'Clave de sincronización inválida' USING ERRCODE = '28000';
  END IF;
  DELETE FROM public.tn_estados e
  WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_filas) f WHERE (f->>'pedido')::integer = e.pedido);
  INSERT INTO public.tn_estados AS e (pedido, base, nivel, evento, quien, evento_at, desde)
  SELECT (f->>'pedido')::integer, f->>'base', coalesce((f->>'nivel')::smallint, 0), f->>'evento', f->>'quien',
         (f->>'evento_at')::timestamptz, (f->>'desde')::timestamptz
  FROM jsonb_array_elements(p_filas) f
  ON CONFLICT (pedido) DO UPDATE SET base = excluded.base, nivel = excluded.nivel, evento = excluded.evento,
    quien = excluded.quien, evento_at = excluded.evento_at, desde = excluded.desde, sync_at = now()
  WHERE (e.base, e.nivel, e.evento, e.quien, e.evento_at, e.desde) IS DISTINCT FROM
        (excluded.base, excluded.nivel, excluded.evento, excluded.quien, excluded.evento_at, excluded.desde);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF p_eventos IS NOT NULL THEN
    -- Solo lo que cambió: se borra lo que ya no viene y se agrega lo nuevo
    WITH n AS (
      SELECT DISTINCT ON ((x->>'pedido')::integer, (x->>'at')::timestamptz, x->>'evento')
             (x->>'pedido')::integer AS pedido, (x->>'at')::timestamptz AS at, x->>'evento' AS evento
      FROM jsonb_array_elements(p_eventos) x
      WHERE x->>'at' IS NOT NULL AND x->>'evento' IS NOT NULL
    )
    DELETE FROM public.tn_estados_eventos v
    WHERE NOT EXISTS (SELECT 1 FROM n WHERE n.pedido = v.pedido AND n.at = v.at AND n.evento = v.evento);
    INSERT INTO public.tn_estados_eventos AS v (pedido, at, evento, nivel, quien, detalle)
    SELECT DISTINCT ON ((x->>'pedido')::integer, (x->>'at')::timestamptz, x->>'evento')
           (x->>'pedido')::integer, (x->>'at')::timestamptz, x->>'evento', (x->>'nivel')::smallint, x->>'quien', x->>'detalle'
    FROM jsonb_array_elements(p_eventos) x
    WHERE x->>'at' IS NOT NULL AND x->>'evento' IS NOT NULL
    ON CONFLICT (pedido, at, evento) DO UPDATE SET nivel = excluded.nivel, quien = excluded.quien, detalle = excluded.detalle
    WHERE (v.nivel, v.quien, v.detalle) IS DISTINCT FROM (excluded.nivel, excluded.quien, excluded.detalle);
  END IF;
  INSERT INTO public.tn_estados_sync (id, ultima_at, cambios) VALUES (1, now(), p_cambios)
  ON CONFLICT (id) DO UPDATE SET ultima_at = now(), cambios = excluded.cambios;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.tn_estados_sync_lote(text, jsonb, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_estados_sync_lote(text, jsonb, integer, jsonb) TO anon, authenticated;

-- Membretes con QR para Transporte ya impresos (Ventas web › Cruce con Dragon). Se imprimen una
-- sola vez: para volver a imprimir uno, la pantalla pide confirmación. 03/12/2026.
CREATE TABLE IF NOT EXISTS public.tn_membretes (
  pedido      integer PRIMARY KEY,          -- número del pedido de Tiendanube
  primera_at  timestamptz NOT NULL DEFAULT now(),
  primera_por text,
  ultima_at   timestamptz NOT NULL DEFAULT now(),
  ultima_por  text,
  veces       integer NOT NULL DEFAULT 1
);
ALTER TABLE public.tn_membretes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tn_membretes FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.tn_membretes_impresos(p_pedidos integer[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_quien text;
BEGIN
  IF NOT private.tengo_permiso('tiendanube.view') THEN
    RAISE EXCEPTION 'Sin permiso para ver las ventas web' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(nullif(trim(u.nombre), ''), u.email) INTO v_quien FROM public.usuarios u WHERE u.id = auth.uid();
  INSERT INTO public.tn_membretes AS m (pedido, primera_por, ultima_por)
  SELECT DISTINCT x, v_quien, v_quien FROM unnest(p_pedidos) x WHERE x IS NOT NULL
  ON CONFLICT (pedido) DO UPDATE SET ultima_at = now(), ultima_por = excluded.ultima_por, veces = m.veces + 1;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('pedido', m.pedido, 'primera_at', m.primera_at, 'primera_por', m.primera_por,
                     'ultima_at', m.ultima_at, 'ultima_por', m.ultima_por, 'veces', m.veces))
                   FROM public.tn_membretes m WHERE m.pedido = ANY (p_pedidos)), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.tn_membretes_impresos(integer[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_membretes_impresos(integer[]) TO authenticated;

-- Quién retira (retiros en un local): el nombre de los datos de retiro de Tiendanube
-- (shipping_address.name) cuando no es el comprador, y el DNI si el cliente lo escribió en la
-- nota hablando del retiro. Va en el membrete. Lo carga sync-tiendanube.js. 03/12/2026.
ALTER TABLE public.tn_pedidos ADD COLUMN IF NOT EXISTS retira text;
ALTER TABLE public.tn_pedidos ADD COLUMN IF NOT EXISTS retira_dni text;

CREATE OR REPLACE FUNCTION public.tn_pedidos_retira_lote(p_token text, p_pedidos jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_n integer;
BEGIN
  IF NOT private.clave_sync_ok('puente', p_token) THEN
    RAISE EXCEPTION 'Clave de sincronización inválida' USING ERRCODE = '28000';
  END IF;
  UPDATE public.tn_pedidos t
  SET retira = nullif(x->>'retira', ''), retira_dni = nullif(x->>'retira_dni', '')
  FROM jsonb_array_elements(p_pedidos) x
  WHERE t.id = (x->>'id')::bigint
    AND (t.retira, t.retira_dni) IS DISTINCT FROM (nullif(x->>'retira', ''), nullif(x->>'retira_dni', ''));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.tn_pedidos_retira_lote(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_pedidos_retira_lote(text, jsonb) TO anon, authenticated;

-- Carga de la PC central. Reemplaza la ventana [p_desde, hoy] completa: lo que ya no
-- está en Dragon (remito borrado, comprobante que no llegó) deja de figurar.
CREATE OR REPLACE FUNCTION public.tn_dragon_sync_lote(p_token text, p_desde date, p_ops jsonb, p_comprobantes jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_o integer; v_c integer;
BEGIN
  IF NOT private.clave_sync_ok('puente', p_token) THEN
    RAISE EXCEPTION 'Clave de sincronización inválida' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(p_ops) <> 'array' OR jsonb_typeof(p_comprobantes) <> 'array'
     OR jsonb_array_length(p_ops) > 20000 OR jsonb_array_length(p_comprobantes) > 40000 THEN
    RAISE EXCEPTION 'Lote inválido' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.tn_dragon_ops WHERE fecha >= p_desde;
  INSERT INTO public.tn_dragon_ops (pedido, fecha, hora, remito, sync_at)
  SELECT DISTINCT ON ((f->>'pedido')::integer)
         (f->>'pedido')::integer, (f->>'fecha')::date, f->>'hora', (f->>'remito')::integer, now()
  FROM jsonb_array_elements(p_ops) f
  WHERE (f->>'pedido') ~ '^\d{1,9}$'
  ORDER BY (f->>'pedido')::integer, (f->>'remito') IS NULL, (f->>'fecha') DESC
  ON CONFLICT (pedido) DO UPDATE SET fecha = excluded.fecha, hora = excluded.hora,
    remito = coalesce(excluded.remito, tn_dragon_ops.remito), sync_at = now();
  GET DIAGNOSTICS v_o = ROW_COUNT;

  DELETE FROM public.tn_dragon_comprobantes WHERE fecha >= p_desde;
  INSERT INTO public.tn_dragon_comprobantes
    (codigo, tipo, letra, pv, numero, fecha, hora, total, unidades, anulado, cliente, remito, ref_pago, sync_at)
  SELECT f->>'codigo', f->>'tipo', nullif(f->>'letra', ''), (f->>'pv')::integer, (f->>'numero')::integer,
         (f->>'fecha')::date, f->>'hora', abs(coalesce((f->>'total')::numeric, 0)), (f->>'unidades')::numeric,
         coalesce((f->>'anulado')::boolean, false), left(f->>'cliente', 80),
         (f->>'remito')::integer, nullif(f->>'ref_pago', ''), now()
  FROM jsonb_array_elements(p_comprobantes) f
  WHERE (f->>'codigo') IS NOT NULL AND (f->>'tipo') IN ('remito', 'factura', 'nc')
  ON CONFLICT (codigo) DO UPDATE SET tipo = excluded.tipo, letra = excluded.letra, pv = excluded.pv,
    numero = excluded.numero, fecha = excluded.fecha, hora = excluded.hora, total = excluded.total,
    unidades = excluded.unidades, anulado = excluded.anulado, cliente = excluded.cliente,
    remito = excluded.remito, ref_pago = excluded.ref_pago, sync_at = now();
  GET DIAGNOSTICS v_c = ROW_COUNT;

  INSERT INTO public.tn_dragon_sync (id, ultima_at, ops, comprobantes, desde)
  VALUES (1, now(), v_o, v_c, p_desde)
  ON CONFLICT (id) DO UPDATE SET ultima_at = now(), ops = excluded.ops, comprobantes = excluded.comprobantes, desde = excluded.desde;
  RETURN jsonb_build_object('ops', v_o, 'comprobantes', v_c);
END;
$$;
REVOKE ALL ON FUNCTION public.tn_dragon_sync_lote(text, date, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_dragon_sync_lote(text, date, jsonb, jsonb) TO anon, authenticated;

-- El lote de pedidos ahora también guarda pago_id
CREATE OR REPLACE FUNCTION public.tn_pedidos_pago_id_lote(p_token text, p_pedidos jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_n integer;
BEGIN
  IF NOT private.clave_sync_ok('puente', p_token) THEN
    RAISE EXCEPTION 'Clave de sincronización inválida' USING ERRCODE = '28000';
  END IF;
  UPDATE public.tn_pedidos p SET pago_id = nullif(trim(f->>'pago_id'), '')
  FROM jsonb_array_elements(p_pedidos) f
  WHERE p.id = (f->>'id')::bigint AND p.pago_id IS DISTINCT FROM nullif(trim(f->>'pago_id'), '');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.tn_pedidos_pago_id_lote(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_pedidos_pago_id_lote(text, jsonb) TO anon, authenticated;

-- Cruce para la pantalla. Pedidos pagados (o cancelados) en el rango por fecha de pago
-- (hora de Córdoba) con sus remitos y comprobantes de Dragon, más las facturas del
-- rango que no se pudieron unir a ningún pedido. La pantalla clasifica.
CREATE OR REPLACE FUNCTION public.tn_cruce_dragon(p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT private.tengo_permiso('tiendanube.view') THEN
    RAISE EXCEPTION 'Sin permiso para ver las ventas web' USING ERRCODE = '42501';
  END IF;
  IF p_hasta < p_desde OR p_hasta - p_desde > 120 THEN
    RAISE EXCEPTION 'Rango inválido (máximo 120 días)' USING ERRCODE = '22023';
  END IF;

  WITH ped AS (
    SELECT p.id, p.numero, p.pagado_at, p.creado_at, p.estado, p.estado_pago, p.estado_envio,
           p.total, p.medio_pago, p.cliente, p.pago_id, p.envio_tipo, p.envio_opcion, p.retira, p.retira_dni
    FROM public.tn_pedidos p
    WHERE coalesce(p.pagado_at, p.creado_at) >= (p_desde::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
      AND coalesce(p.pagado_at, p.creado_at) <  ((p_hasta + 1)::timestamp AT TIME ZONE 'America/Argentina/Cordoba')
      AND (p.estado_pago = 'paid' OR p.estado = 'cancelled')
  ),
  -- Comprobante -> pedido: por el remito (operación de Dragon) o por el número de operación del pago
  fac AS (
    SELECT c.*, coalesce(o.pedido, pp.numero) AS pedido
    FROM public.tn_dragon_comprobantes c
    LEFT JOIN public.tn_dragon_ops o ON o.remito = c.remito
    LEFT JOIN LATERAL (SELECT numero FROM public.tn_pedidos t WHERE c.ref_pago IS NOT NULL AND t.pago_id = c.ref_pago LIMIT 1) pp ON true
    WHERE c.tipo IN ('factura', 'nc')
  )
  SELECT jsonb_build_object(
    'pedidos', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ped.id, 'numero', ped.numero, 'pagado_at', ped.pagado_at, 'creado_at', ped.creado_at,
        'estado', ped.estado, 'estado_pago', ped.estado_pago, 'estado_envio', ped.estado_envio,
        'total', ped.total, 'medio_pago', ped.medio_pago, 'cliente', ped.cliente,
        'envio_tipo', ped.envio_tipo, 'envio_opcion', ped.envio_opcion, 'retira', ped.retira, 'retira_dni', ped.retira_dni,
        'op', (SELECT jsonb_build_object('fecha', o.fecha, 'hora', o.hora, 'remito', o.remito)
                 FROM public.tn_dragon_ops o WHERE o.pedido = ped.numero),
        'remitos', coalesce((SELECT jsonb_agg(jsonb_build_object('numero', r.numero, 'fecha', r.fecha, 'total', r.total, 'anulado', r.anulado) ORDER BY r.numero)
                 FROM public.tn_dragon_comprobantes r
                 WHERE r.tipo = 'remito' AND r.pv = 1
                   AND r.numero IN (SELECT o.remito FROM public.tn_dragon_ops o WHERE o.pedido = ped.numero)), '[]'::jsonb),
        'comprobantes', coalesce((SELECT jsonb_agg(jsonb_build_object('tipo', f.tipo, 'letra', f.letra, 'numero', f.numero, 'fecha', f.fecha,
                   'hora', f.hora, 'total', f.total, 'anulado', f.anulado, 'remito', f.remito) ORDER BY f.fecha, f.hora, f.numero)
                 FROM fac f WHERE f.pedido = ped.numero), '[]'::jsonb),
        'tn', (SELECT jsonb_build_object('nivel', e.nivel, 'evento', e.evento, 'quien', e.quien, 'at', e.evento_at, 'desde', e.desde,
                   'eventos', coalesce((SELECT jsonb_agg(jsonb_build_object('at', v.at, 'evento', v.evento, 'nivel', v.nivel, 'quien', v.quien, 'detalle', v.detalle) ORDER BY v.at)
                                        FROM public.tn_estados_eventos v WHERE v.pedido = ped.numero), '[]'::jsonb))
                 FROM public.tn_estados e WHERE e.pedido = ped.numero),
        'membrete', (SELECT jsonb_build_object('pedido', m.pedido, 'primera_at', m.primera_at, 'primera_por', m.primera_por,
                   'ultima_at', m.ultima_at, 'ultima_por', m.ultima_por, 'veces', m.veces)
                 FROM public.tn_membretes m WHERE m.pedido = ped.numero)
      ) ORDER BY ped.pagado_at NULLS LAST)
      FROM ped), '[]'::jsonb),
    'sin_pedido', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tipo', f.tipo, 'letra', f.letra, 'numero', f.numero, 'fecha', f.fecha, 'hora', f.hora,
               'total', f.total, 'anulado', f.anulado, 'cliente', f.cliente, 'remito', f.remito) ORDER BY f.fecha, f.numero)
      FROM fac f WHERE f.pedido IS NULL AND NOT f.anulado AND f.fecha BETWEEN p_desde AND p_hasta), '[]'::jsonb),
    'sync', (SELECT jsonb_build_object('ultima_at', s.ultima_at, 'desde', s.desde) FROM public.tn_dragon_sync s WHERE s.id = 1),
    'estados_at', (SELECT x.ultima_at FROM public.tn_estados_sync x WHERE x.id = 1)
  ) INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.tn_cruce_dragon(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tn_cruce_dragon(date, date) TO authenticated;

COMMIT;
