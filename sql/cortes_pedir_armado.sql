-- ============================================================================
-- CORTES NUEVOS → PEDIR ARMADO  (mockups/cortes-nuevos-pedir-armado.html)
--
-- Cuando entra un corte, Mayorista lo reparte entre los clientes que lo esperan
-- (Cortes nuevos) y lo manda al piso como un pedido de armado:
--
--   * Uno por cliente: un armado por pedido de venta, con SOLO lo repartido de
--     ese artículo. Cada uno lo puede agarrar un legajo distinto.
--   * Todo el corte junto: los mismos armados (uno por pedido) pero atados con
--     corte_grupo. Un solo legajo acepta el grupo entero, lo arma en bolsas por
--     cliente (armado_escanear_corte pone cada prenda en la bolsa del pedido más
--     viejo que todavía la necesita) y lo cierra todo junto.
--
-- Se reusan las tablas y funciones del armado de pedidos (sql/mayorista_armados.sql):
-- campana, push, pausas, "una tarea a la vez", faltantes y Pedidos de venta siguen
-- andando igual. Lo nuevo:
--   - mayorista_armados.corte_articulo / corte_grupo
--   - mayorista_armados_items.separado_sumado: al cerrar un armado de corte, lo
--     escaneado se suma a pedidos_venta_separado (columna Separado de Pedidos de
--     venta) y el corte deja de figurar pendiente en Cortes nuevos.
--   - pve_recalcular ignora los armados de corte: armar un artículo no pone el
--     pedido entero en verde.
--   - Aviso "Entraron cortes nuevos": cortes_stock_visto guarda el último stock
--     visto de cada artículo pendiente; si estaba en 0 y ahora hay, entró un corte.
--
-- node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/cortes_pedir_armado.sql
-- Idempotente.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. Columnas
-- --------------------------------------------------------------------------
ALTER TABLE public.mayorista_armados
  ADD COLUMN IF NOT EXISTS corte_articulo text,
  ADD COLUMN IF NOT EXISTS corte_grupo uuid;

ALTER TABLE public.mayorista_armados_items
  ADD COLUMN IF NOT EXISTS separado_sumado integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS mayorista_armados_corte_grupo_idx
  ON public.mayorista_armados (corte_grupo) WHERE corte_grupo IS NOT NULL;
CREATE INDEX IF NOT EXISTS mayorista_armados_corte_art_idx
  ON public.mayorista_armados (corte_articulo, creado_at DESC) WHERE corte_articulo IS NOT NULL;

-- --------------------------------------------------------------------------
-- 2. Pedir el armado de un corte
--    p_items = [{ "codigo": "...", "color": "02", "talle": "M", "cantidad": 3 }, ...]
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pedir_armado_corte(
  p_articulo  text,
  p_items     jsonb,
  p_prioridad text DEFAULT 'normal',
  p_juntos    boolean DEFAULT false,
  p_obs       text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_art    text := upper(regexp_replace(coalesce(p_articulo, ''), '\s', '', 'g'));
  v_grupo  uuid := CASE WHEN p_juntos THEN gen_random_uuid() END;
  v_ped    public.pedidos_venta%ROWTYPE;
  v_id     uuid;
  v_n      integer := 0;
  v_uni    integer := 0;
  v_u      integer;
  v_quien  text;
  v_salt   jsonb := '[]'::jsonb;
  v_ids    uuid[] := '{}';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '28000';
  END IF;
  IF NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    RAISE EXCEPTION 'Sin permiso para pedir el armado de pedidos' USING ERRCODE = '42501';
  END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('urgente', 'normal', 'baja') THEN
    RAISE EXCEPTION 'Prioridad inválida: urgente, normal o baja' USING ERRCODE = '22023';
  END IF;
  IF v_art = '' THEN
    RAISE EXCEPTION 'Falta el artículo' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No hay nada repartido para armar' USING ERRCODE = '22023';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _corte_pedido (col text, tal text, cant integer) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _corte_items (linea integer, descripcion text, color text, talle text, cantidad integer) ON COMMIT DROP;

  -- Del pedido más viejo al más nuevo: así quedan numeradas las bolsas
  FOR v_ped IN
    SELECT p.* FROM public.pedidos_venta p
     WHERE p.codigo IN (SELECT DISTINCT btrim(x->>'codigo') FROM jsonb_array_elements(p_items) x)
     ORDER BY p.fecha NULLS LAST, p.numero NULLS LAST, p.codigo
  LOOP
    IF coalesce(v_ped.anulado, false) THEN
      v_salt := v_salt || jsonb_build_object('numero', v_ped.numero, 'cliente', coalesce(v_ped.cliente_nombre, v_ped.cliente), 'motivo', 'está anulado');
      CONTINUE;
    END IF;
    -- Un pedido tiene un solo armado abierto a la vez (índice mayorista_armados_activo_uq)
    SELECT coalesce(a.aceptado_nombre, CASE WHEN a.corte_articulo IS NOT NULL THEN 'corte ' || a.corte_articulo ELSE 'el pedido entero' END)
      INTO v_quien
      FROM public.mayorista_armados a
     WHERE a.pedido_codigo = v_ped.codigo AND a.estado IN ('pendiente', 'aceptado')
     LIMIT 1;
    IF FOUND THEN
      v_salt := v_salt || jsonb_build_object('numero', v_ped.numero, 'cliente', coalesce(v_ped.cliente_nombre, v_ped.cliente),
                                             'motivo', 'ya tiene un armado abierto (' || v_quien || ')');
      CONTINUE;
    END IF;

    DELETE FROM _corte_pedido WHERE true;
    DELETE FROM _corte_items WHERE true;
    INSERT INTO _corte_pedido
    SELECT upper(btrim(coalesce(x->>'color', ''))), upper(btrim(coalesce(x->>'talle', ''))),
           sum(greatest(coalesce((x->>'cantidad')::numeric, 0), 0))::integer
      FROM jsonb_array_elements(p_items) x
     WHERE btrim(x->>'codigo') = v_ped.codigo
     GROUP BY 1, 2;

    -- Tope: lo que el cliente todavía tiene de saldo en Dragon de ese SKU
    INSERT INTO _corte_items
    SELECT row_number() OVER (ORDER BY q.col, q.tal)::integer,
           q.descr, q.color, q.talle, q.cant
      FROM (
        SELECT c.col, c.tal,
               min(i.descripcion) AS descr,
               coalesce(min(i.color), nullif(c.col, '')) AS color,
               coalesce(min(i.talle), nullif(c.tal, '')) AS talle,
               least(c.cant, coalesce((
                 SELECT sum(e.saldo) FROM public.estado_pedidos_items e
                  WHERE e.codigo = v_ped.codigo
                    AND upper(btrim(e.articulo)) = v_art
                    AND upper(btrim(coalesce(e.color, ''))) = c.col
                    AND upper(btrim(coalesce(e.talle, ''))) = c.tal), 0))::integer AS cant
          FROM _corte_pedido c
          LEFT JOIN public.pedidos_venta_items i
            ON i.codigo = v_ped.codigo
           AND upper(regexp_replace(coalesce(i.articulo, ''), '\s', '', 'g')) = v_art
           AND upper(btrim(coalesce(i.color, ''))) = c.col
           AND upper(btrim(coalesce(i.talle, ''))) = c.tal
         GROUP BY c.col, c.tal, c.cant
      ) q
     WHERE q.cant > 0;

    IF NOT EXISTS (SELECT 1 FROM _corte_items) THEN
      v_salt := v_salt || jsonb_build_object('numero', v_ped.numero, 'cliente', coalesce(v_ped.cliente_nombre, v_ped.cliente),
                                             'motivo', 'ya no tiene saldo de ' || v_art);
      CONTINUE;
    END IF;

    -- clock_timestamp: cada armado del corte queda con su hora, en el orden de las bolsas
    INSERT INTO public.mayorista_armados
      (pedido_codigo, pedido_numero, cliente, cliente_nombre, prioridad, obs, creado_por, creado_at,
       corte_articulo, corte_grupo)
    VALUES
      (v_ped.codigo, v_ped.numero, v_ped.cliente, v_ped.cliente_nombre, p_prioridad,
       coalesce(nullif(btrim(coalesce(p_obs, '')), ''), 'Corte nuevo ' || v_art), auth.uid(), clock_timestamp(),
       v_art, v_grupo)
    RETURNING id INTO v_id;

    INSERT INTO public.mayorista_armados_items (armado_id, linea, articulo, descripcion, color, talle, cantidad)
    SELECT v_id, c.linea, v_art, c.descripcion, c.color, c.talle, c.cantidad FROM _corte_items c;

    SELECT coalesce(sum(cantidad), 0)::integer INTO v_u FROM _corte_items;
    v_uni := v_uni + v_u;
    v_n := v_n + 1;
    v_ids := v_ids || v_id;
  END LOOP;

  -- "Todo junto" con un solo cliente es un armado común
  IF v_grupo IS NOT NULL AND v_n < 2 THEN
    UPDATE public.mayorista_armados SET corte_grupo = NULL WHERE corte_grupo = v_grupo;
    v_grupo := NULL;
  END IF;

  RETURN jsonb_build_object('creados', v_n, 'unidades', v_uni, 'grupo', v_grupo, 'ids', to_jsonb(v_ids), 'salteados', v_salt);
END;
$$;

-- --------------------------------------------------------------------------
-- 3. Lo que está en armado de un artículo (para Cortes nuevos): lo abierto
--    de cualquier armado y los cortes de ese artículo cerrados hace poco.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cortes_en_armado(p_articulo text)
RETURNS TABLE (armado_id uuid, codigo text, estado text, corte boolean, grupo uuid, prioridad text,
               aceptado_nombre text, aceptado_legajo text, creado_at timestamptz, hecho_at timestamptz,
               faltantes integer, color text, talle text, cantidad integer, escaneadas integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_art text := upper(regexp_replace(coalesce(p_articulo, ''), '\s', '', 'g'));
BEGIN
  IF NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    RAISE EXCEPTION 'No tenés permiso para ver pedidos de venta' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.id, a.pedido_codigo, a.estado, a.corte_articulo IS NOT NULL, a.corte_grupo, a.prioridad,
         a.aceptado_nombre, a.aceptado_legajo, a.creado_at, a.hecho_at, a.faltantes,
         upper(btrim(coalesce(i.color, ''))), upper(btrim(coalesce(i.talle, ''))), i.cantidad, i.escaneadas
    FROM public.mayorista_armados a
    JOIN public.mayorista_armados_items i ON i.armado_id = a.id
   WHERE upper(regexp_replace(coalesce(i.articulo, ''), '\s', '', 'g')) = v_art
     AND (a.estado IN ('pendiente', 'aceptado')
          OR (a.corte_articulo = v_art AND a.hecho_at >= now() - interval '3 days'));
END;
$$;

-- --------------------------------------------------------------------------
-- 4. Al cerrar un armado de corte, lo escaneado pasa a Separado
--    (idempotente por renglón: separado_sumado guarda lo que ya se sumó)
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.corte_sumar_separado(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_a     public.mayorista_armados%ROWTYPE;
  r       record;
  v_ped   integer;
  v_antes integer;
  v_nuevo integer;
  v_nom   text;
BEGIN
  SELECT * INTO v_a FROM public.mayorista_armados WHERE id = p_id;
  IF v_a.id IS NULL OR v_a.corte_articulo IS NULL THEN RETURN; END IF;
  v_nom := coalesce(v_a.aceptado_nombre, 'Armado de corte');

  FOR r IN
    SELECT upper(btrim(coalesce(i.color, ''))) AS col, upper(btrim(coalesce(i.talle, ''))) AS tal,
           sum(least(coalesce(i.escaneadas, 0), i.cantidad) - i.separado_sumado)::integer AS delta
      FROM public.mayorista_armados_items i
     WHERE i.armado_id = p_id
     GROUP BY 1, 2
    HAVING sum(least(coalesce(i.escaneadas, 0), i.cantidad) - i.separado_sumado) <> 0
  LOOP
    SELECT coalesce(sum(round(pi.cantidad)), 0)::integer INTO v_ped
      FROM public.pedidos_venta_items pi
     WHERE pi.codigo = v_a.pedido_codigo
       AND upper(regexp_replace(coalesce(pi.articulo, ''), '\s', '', 'g')) = v_a.corte_articulo
       AND upper(btrim(coalesce(pi.color, ''))) = r.col
       AND upper(btrim(coalesce(pi.talle, ''))) = r.tal;

    SELECT CASE WHEN s.cantidad IS NULL THEN v_ped ELSE s.cantidad END INTO v_antes
      FROM public.pedidos_venta_separado s
     WHERE s.codigo = v_a.pedido_codigo AND s.articulo = v_a.corte_articulo AND s.color = r.col AND s.talle = r.tal;
    v_nuevo := greatest(0, least(greatest(v_ped, 0), coalesce(v_antes, 0) + r.delta));

    IF v_nuevo > 0 THEN
      INSERT INTO public.pedidos_venta_separado (codigo, articulo, color, talle, cantidad, marcado_por, marcado_nombre)
      VALUES (v_a.pedido_codigo, v_a.corte_articulo, r.col, r.tal, v_nuevo, v_a.aceptado_por, v_nom)
      ON CONFLICT (codigo, articulo, color, talle) DO UPDATE
        SET cantidad = excluded.cantidad, marcado_por = excluded.marcado_por,
            marcado_nombre = excluded.marcado_nombre, marcado_at = now();
    ELSE
      DELETE FROM public.pedidos_venta_separado
       WHERE codigo = v_a.pedido_codigo AND articulo = v_a.corte_articulo AND color = r.col AND talle = r.tal;
    END IF;
  END LOOP;

  UPDATE public.mayorista_armados_items i
     SET separado_sumado = least(coalesce(i.escaneadas, 0), i.cantidad)
   WHERE i.armado_id = p_id AND i.separado_sumado <> least(coalesce(i.escaneadas, 0), i.cantidad);
END;
$$;

CREATE OR REPLACE FUNCTION private.corte_tg_separado()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.corte_articulo IS NOT NULL AND NEW.estado = 'hecho' AND OLD.estado IS DISTINCT FROM 'hecho' THEN
    PERFORM private.corte_sumar_separado(NEW.id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS mayorista_armados_corte_separado ON public.mayorista_armados;
CREATE TRIGGER mayorista_armados_corte_separado
  AFTER UPDATE OF estado ON public.mayorista_armados
  FOR EACH ROW EXECUTE FUNCTION private.corte_tg_separado();

-- --------------------------------------------------------------------------
-- 5. Corte "todo junto": el tiempo lo corre el primero del grupo; al cerrar
--    se reparte entre los pedidos según las unidades armadas.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.corte_grupo_tiempo(p_grupo uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_seg  integer;
  v_ini  timestamptz;
  v_tot  integer;
BEGIN
  SELECT coalesce(sum(a.crono_segundos), 0)::integer, min(a.iniciado_at)
    INTO v_seg, v_ini
    FROM public.mayorista_armados a WHERE a.corte_grupo = p_grupo;
  SELECT coalesce(sum(least(coalesce(i.escaneadas, 0), i.cantidad)), 0)::integer INTO v_tot
    FROM public.mayorista_armados_items i JOIN public.mayorista_armados a ON a.id = i.armado_id
   WHERE a.corte_grupo = p_grupo;

  UPDATE public.mayorista_armados a
     SET crono_segundos = CASE WHEN v_tot > 0
                               THEN round(v_seg::numeric * coalesce((
                                      SELECT sum(least(coalesce(i.escaneadas, 0), i.cantidad))
                                        FROM public.mayorista_armados_items i WHERE i.armado_id = a.id), 0) / v_tot)::integer
                               ELSE round(v_seg::numeric / greatest((SELECT count(*) FROM public.mayorista_armados x WHERE x.corte_grupo = p_grupo), 1))::integer
                          END,
         iniciado_at = coalesce(a.iniciado_at, v_ini),
         crono_estado = 'finalizado',
         crono_desde = NULL
   WHERE a.corte_grupo = p_grupo AND a.estado = 'hecho';
END;
$$;

-- Un armado del grupo no se cierra solo: se cierran todos juntos cuando no queda nada
CREATE OR REPLACE FUNCTION private.armado_cerrar_si_listo(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_pend  integer;
  v_fal   integer;
  v_grupo uuid;
BEGIN
  SELECT a.corte_grupo INTO v_grupo FROM public.mayorista_armados a WHERE a.id = p_id;

  IF v_grupo IS NOT NULL THEN
    SELECT count(*) FILTER (WHERE i.estado = 'pendiente'),
           count(*) FILTER (WHERE i.estado = 'faltante')
      INTO v_pend, v_fal
      FROM public.mayorista_armados_items i
      JOIN public.mayorista_armados a ON a.id = i.armado_id
     WHERE a.corte_grupo = v_grupo;
    IF v_pend > 0 THEN
      UPDATE public.mayorista_armados
         SET estado = 'aceptado', hecho_at = NULL, faltantes = 0
       WHERE corte_grupo = v_grupo AND estado = 'hecho' AND v_fal = 0;
      RETURN;
    END IF;
    UPDATE public.mayorista_armados a
       SET estado = 'hecho',
           hecho_at = coalesce(a.hecho_at, now()),
           faltantes = coalesce((
             SELECT sum(greatest(i.cantidad - least(coalesce(i.escaneadas, 0), i.cantidad), 0))
               FROM public.mayorista_armados_items i WHERE i.armado_id = a.id AND i.estado = 'faltante'), 0)::integer
     WHERE a.corte_grupo = v_grupo AND a.estado = 'aceptado';
    PERFORM private.corte_grupo_tiempo(v_grupo);
    RETURN;
  END IF;

  SELECT count(*) FILTER (WHERE i.estado = 'pendiente'),
         coalesce(
           sum(greatest(i.cantidad - least(coalesce(i.escaneadas, 0), i.cantidad), 0))
             FILTER (WHERE i.estado = 'faltante'),
           0
         )::integer
    INTO v_pend, v_fal
    FROM public.mayorista_armados_items i
   WHERE i.armado_id = p_id;

  IF v_pend > 0 THEN
    UPDATE public.mayorista_armados
       SET estado = CASE WHEN estado = 'hecho' THEN 'aceptado' ELSE estado END,
           hecho_at = CASE WHEN estado = 'hecho' THEN NULL ELSE hecho_at END,
           faltantes = CASE WHEN estado = 'hecho' THEN 0 ELSE faltantes END
     WHERE id = p_id AND estado = 'hecho' AND v_fal = 0;
    RETURN;
  END IF;

  UPDATE public.mayorista_armados
     SET estado = 'hecho',
         hecho_at = coalesce(hecho_at, now()),
         faltantes = v_fal
   WHERE id = p_id AND estado = 'aceptado';
END;
$$;

-- Aceptar: en un grupo se lleva todos los pedidos del corte
CREATE OR REPLACE FUNCTION public.armado_aceptar(p_id uuid, p_legajo text DEFAULT NULL::text, p_nombre text DEFAULT NULL::text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_n      integer := 0;
  v_asig   text;
  v_nombre text;
  v_mio    text;
  v_grupo  uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '28000';
  END IF;
  IF NOT (
    private.tengo_permiso('pedidos_venta.view')
    OR private.tengo_permiso('mayorista.repos_piso')
  ) THEN
    RAISE EXCEPTION 'Sin permiso para tomar armados' USING ERRCODE = '42501';
  END IF;

  SELECT asignado_legajo, asignado_nombre, corte_grupo INTO v_asig, v_nombre, v_grupo
    FROM public.mayorista_armados WHERE id = p_id;
  IF v_asig IS NOT NULL AND NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    SELECT btrim(coalesce(u.legajo::text, '')) INTO v_mio FROM public.usuarios u WHERE u.id = auth.uid();
    IF coalesce(v_mio, '') <> btrim(v_asig) THEN
      RAISE EXCEPTION 'Este armado es de %, el responsable del local', coalesce(v_nombre, 'otro legajo') USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.mayorista_armados
     SET estado = 'aceptado',
         aceptado_at = now(),
         aceptado_por = auth.uid(),
         aceptado_legajo = nullif(trim(coalesce(p_legajo, '')), ''),
         aceptado_nombre = nullif(trim(coalesce(p_nombre, '')), '')
   WHERE id = p_id
     AND estado = 'pendiente';
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF v_n > 0 AND v_grupo IS NOT NULL THEN
    UPDATE public.mayorista_armados
       SET estado = 'aceptado',
           aceptado_at = now(),
           aceptado_por = auth.uid(),
           aceptado_legajo = nullif(trim(coalesce(p_legajo, '')), ''),
           aceptado_nombre = nullif(trim(coalesce(p_nombre, '')), '')
     WHERE corte_grupo = v_grupo AND id <> p_id AND estado = 'pendiente';
  END IF;

  RETURN v_n > 0;
END;
$$;

-- Soltar: en un grupo se sueltan todos los pedidos del corte
CREATE OR REPLACE FUNCTION public.armado_rechazar(p_id uuid, p_motivo text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_arm    public.mayorista_armados%ROWTYPE;
  v_nombre text;
  v_ids    uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No estás autenticado' USING ERRCODE = '28000';
  END IF;
  IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN
    RAISE EXCEPTION 'Contá brevemente por qué no lo podés hacer' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_arm FROM public.mayorista_armados WHERE id = p_id FOR UPDATE;
  IF v_arm.id IS NULL THEN
    RAISE EXCEPTION 'Ese armado ya no existe' USING ERRCODE = 'P0002';
  END IF;
  IF v_arm.estado <> 'aceptado' THEN
    RAISE EXCEPTION 'Solo podés soltar un armado que tenés en curso' USING ERRCODE = '55000';
  END IF;
  IF NOT (private.es_admin() OR v_arm.aceptado_por = auth.uid()) THEN
    RAISE EXCEPTION 'Ese armado lo tomó otro legajo' USING ERRCODE = '42501';
  END IF;

  SELECT array_agg(a.id) INTO v_ids FROM public.mayorista_armados a
   WHERE a.id = p_id
      OR (v_arm.corte_grupo IS NOT NULL AND a.corte_grupo = v_arm.corte_grupo AND a.estado = 'aceptado');

  SELECT coalesce(nullif(btrim(coalesce(u.legajo::text, '')), ''), u.nombre::text, u.email)
    INTO v_nombre FROM public.usuarios u WHERE u.id = auth.uid();

  UPDATE public.piso_pausas
     SET estado = 'cancelada', hasta = coalesce(hasta, now())
   WHERE armado_id = ANY (v_ids) AND estado IN ('pendiente', 'autorizada') AND hasta IS NULL;

  UPDATE public.mayorista_armados
     SET estado = 'pendiente',
         aceptado_at = NULL, aceptado_por = NULL, aceptado_legajo = NULL, aceptado_nombre = NULL,
         hecho_at = NULL, iniciado_at = NULL,
         crono_estado = 'inactiva', crono_segundos = 0, crono_desde = NULL,
         liberado_motivo = btrim(p_motivo),
         liberado_at = now(),
         liberado_por = auth.uid(),
         liberado_nombre = coalesce(nullif(btrim(v_nombre), ''), 'Legajo'),
         liberado_veces = liberado_veces + 1
   WHERE id = ANY (v_ids);

  RETURN true;
END;
$$;

-- Finalizar: en un grupo se cierran todos los pedidos del corte juntos
CREATE OR REPLACE FUNCTION public.armado_finalizar(p_id uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_acept uuid;
  v_est   text;
  v_grupo uuid;
  v_fal   integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '28000';
  END IF;

  SELECT a.aceptado_por, a.estado, a.corte_grupo INTO v_acept, v_est, v_grupo
    FROM public.mayorista_armados a WHERE a.id = p_id FOR UPDATE;
  IF v_acept IS NULL THEN
    RAISE EXCEPTION 'Ese armado no existe' USING ERRCODE = 'P0002';
  END IF;
  IF v_acept <> auth.uid() AND NOT private.tengo_permiso('pedidos_venta.view') THEN
    RAISE EXCEPTION 'Ese armado lo está haciendo otro legajo' USING ERRCODE = '42501';
  END IF;
  IF v_est <> 'aceptado' THEN
    RAISE EXCEPTION 'Ese armado ya no está en curso' USING ERRCODE = 'P0002';
  END IF;

  IF v_grupo IS NOT NULL THEN
    SELECT coalesce(sum(greatest(i.cantidad - least(coalesce(i.escaneadas, 0), i.cantidad), 0)), 0)::integer
      INTO v_fal
      FROM public.mayorista_armados_items i
      JOIN public.mayorista_armados a ON a.id = i.armado_id
     WHERE a.corte_grupo = v_grupo AND a.estado = 'aceptado' AND i.estado = 'pendiente';

    UPDATE public.mayorista_armados_items i
       SET escaneadas = coalesce(i.escaneadas, 0), estado = 'faltante'
     WHERE i.estado = 'pendiente'
       AND i.armado_id IN (SELECT a.id FROM public.mayorista_armados a WHERE a.corte_grupo = v_grupo AND a.estado = 'aceptado');

    UPDATE public.mayorista_armados a
       SET estado = 'hecho',
           hecho_at = now(),
           faltantes = coalesce((
             SELECT sum(greatest(i.cantidad - least(coalesce(i.escaneadas, 0), i.cantidad), 0))
               FROM public.mayorista_armados_items i WHERE i.armado_id = a.id AND i.estado = 'faltante'), 0)::integer
     WHERE a.corte_grupo = v_grupo AND a.estado = 'aceptado';

    PERFORM private.corte_grupo_tiempo(v_grupo);
    RETURN v_fal;
  END IF;

  SELECT coalesce(sum(greatest(i.cantidad - least(coalesce(i.escaneadas, 0), i.cantidad), 0)), 0)::integer
    INTO v_fal
    FROM public.mayorista_armados_items i
   WHERE i.armado_id = p_id AND i.estado = 'pendiente';

  UPDATE public.mayorista_armados_items i
     SET escaneadas = coalesce(i.escaneadas, 0),
         estado = 'faltante'
   WHERE i.armado_id = p_id
     AND i.estado = 'pendiente';

  UPDATE public.mayorista_armados
     SET estado = 'hecho',
         hecho_at = now(),
         faltantes = v_fal
   WHERE id = p_id;

  RETURN v_fal;
END;
$$;

-- Escanear en el corte "todo junto": la prenda va a la bolsa del pedido más
-- viejo que todavía la necesita. Devuelve en qué armado (bolsa) quedó.
CREATE OR REPLACE FUNCTION public.armado_escanear_corte(p_grupo uuid, p_codigo text)
RETURNS TABLE (armado_id uuid, item_linea integer, item_escaneadas integer, item_cantidad integer, item_estado text, item_articulo text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cb  record;
  v_arm uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '28000';
  END IF;
  v_cb := private.parsear_codigo_barras(p_codigo);
  IF coalesce(v_cb.codigo, '') = '' THEN
    RAISE EXCEPTION 'Código vacío' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.mayorista_armados a
     WHERE a.corte_grupo = p_grupo AND a.estado = 'aceptado'
       AND (a.aceptado_por = auth.uid() OR private.tengo_permiso('pedidos_venta.view'))
  ) THEN
    RAISE EXCEPTION 'Ese corte no está en curso con vos' USING ERRCODE = 'P0002';
  END IF;

  SELECT i.armado_id INTO v_arm
    FROM public.mayorista_armados_items i
    JOIN public.mayorista_armados a ON a.id = i.armado_id
   WHERE a.corte_grupo = p_grupo AND a.estado = 'aceptado'
     AND i.estado <> 'faltante'
     AND i.escaneadas < i.cantidad
     AND upper(regexp_replace(coalesce(i.articulo, ''), '\s', '', 'g')) = v_cb.codigo
     AND (v_cb.color IS NULL OR private.mismo_color(i.color, v_cb.color))
     AND (v_cb.talle IS NULL OR upper(btrim(coalesce(i.talle, ''))) = upper(btrim(v_cb.talle)))
   ORDER BY a.creado_at, a.id, i.linea
   LIMIT 1;

  IF v_arm IS NULL THEN
    RAISE EXCEPTION '% no está pendiente en este corte', v_cb.codigo
      || CASE WHEN v_cb.color IS NOT NULL THEN ' color ' || v_cb.color ELSE '' END
      || CASE WHEN v_cb.talle IS NOT NULL THEN ' talle ' || v_cb.talle ELSE '' END
      USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  SELECT v_arm, e.item_linea, e.item_escaneadas, e.item_cantidad, e.item_estado, e.item_articulo
    FROM public.armado_escanear(v_arm, p_codigo) e;
END;
$$;

-- --------------------------------------------------------------------------
-- 6. Pedidos de venta: el estado del pedido ignora los armados de corte
--    (armar un artículo no pone el pedido entero en verde). Igual que antes
--    salvo el filtro corte_articulo IS NULL.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.pve_recalcular(p_codigo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE
  v_ped  public.pedidos_venta%ROWTYPE;
  v_arm  public.mayorista_armados%ROWTYPE;
  v_lote uuid;
  v_loc  text;
  r      record;
BEGIN
  SELECT * INTO v_ped FROM public.pedidos_venta WHERE codigo = p_codigo;
  IF v_ped.codigo IS NULL THEN
    DELETE FROM public.pedidos_venta_estado WHERE codigo = p_codigo;
    RETURN;
  END IF;

  -- 1) Armado (el más nuevo, sin contar los de corte): gana el legajo que lo aceptó
  SELECT * INTO v_arm FROM public.mayorista_armados
   WHERE pedido_codigo = p_codigo AND corte_articulo IS NULL
   ORDER BY creado_at DESC LIMIT 1;
  IF v_arm.id IS NOT NULL THEN
    SELECT count(*)::integer AS lineas,
           count(*) FILTER (WHERE ai.estado <> 'pendiente')::integer AS lineas_ok,
           coalesce(sum(ai.cantidad), 0)::integer AS unidades,
           coalesce(sum(least(coalesce(ai.escaneadas, 0), ai.cantidad)), 0)::integer AS unidades_ok
      INTO r FROM public.mayorista_armados_items ai WHERE ai.armado_id = v_arm.id;
    INSERT INTO public.pedidos_venta_estado AS e
      (codigo, fecha, origen, estado, armado_id, lote_id, local, prioridad, obs, legajo, nombre,
       lineas, lineas_ok, unidades, unidades_ok, faltantes, liberado_motivo, liberado_nombre, liberado_at, actualizado_at)
    VALUES (p_codigo, v_ped.fecha, 'armado', v_arm.estado, v_arm.id, NULL, v_arm.asignado_local, v_arm.prioridad, v_arm.obs,
            coalesce(v_arm.aceptado_legajo, v_arm.asignado_legajo), coalesce(v_arm.aceptado_nombre, v_arm.asignado_nombre),
            r.lineas, r.lineas_ok, r.unidades, r.unidades_ok, v_arm.faltantes,
            v_arm.liberado_motivo, v_arm.liberado_nombre, v_arm.liberado_at, now())
    ON CONFLICT (codigo) DO UPDATE SET
      fecha = excluded.fecha, origen = excluded.origen, estado = excluded.estado, armado_id = excluded.armado_id,
      lote_id = NULL, local = excluded.local, prioridad = excluded.prioridad, obs = excluded.obs,
      legajo = excluded.legajo, nombre = excluded.nombre, lineas = excluded.lineas, lineas_ok = excluded.lineas_ok,
      unidades = excluded.unidades, unidades_ok = excluded.unidades_ok, faltantes = excluded.faltantes,
      liberado_motivo = excluded.liberado_motivo, liberado_nombre = excluded.liberado_nombre,
      liberado_at = excluded.liberado_at, actualizado_at = now();
    RETURN;
  END IF;

  IF v_ped.motivo IS DISTINCT FROM 'VTD' THEN
    DELETE FROM public.pedidos_venta_estado WHERE codigo = p_codigo;
    RETURN;
  END IF;

  -- 2) VTD: la repo de ese día que tiene ese local
  v_loc := upper(btrim(coalesce(v_ped.cliente, '')));
  SELECT l.id INTO v_lote FROM public.mayorista_lotes l
   WHERE l.fecha = v_ped.fecha
     AND EXISTS (SELECT 1 FROM public.mayorista_items mi WHERE mi.lote_id = l.id AND upper(btrim(mi.local)) = v_loc)
   ORDER BY l.created_at DESC LIMIT 1;

  IF v_lote IS NOT NULL THEN
    SELECT count(*)::integer AS lineas,
           count(*) FILTER (WHERE mi.estado <> 'pendiente')::integer AS lineas_ok,
           count(*) FILTER (WHERE mi.estado = 'pendiente')::integer AS pend,
           coalesce(sum(mi.cantidad), 0)::integer AS unidades,
           coalesce(sum(CASE WHEN mi.estado = 'hecho' THEN mi.cantidad ELSE least(coalesce(mi.escaneadas, 0), mi.cantidad) END), 0)::integer AS unidades_ok,
           coalesce(sum(CASE WHEN mi.estado = 'faltante' THEN mi.cantidad - least(coalesce(mi.escaneadas, 0), mi.cantidad) ELSE 0 END), 0)::integer AS faltantes,
           (SELECT e.legajo::text FROM public.mayorista_responsables rr JOIN public.empleados e ON e.id = rr.empleado_id
             WHERE rr.lote_id = v_lote AND upper(btrim(rr.local)) = v_loc LIMIT 1) AS legajo,
           (SELECT e.nombre::text FROM public.mayorista_responsables rr JOIN public.empleados e ON e.id = rr.empleado_id
             WHERE rr.lote_id = v_lote AND upper(btrim(rr.local)) = v_loc LIMIT 1) AS nombre
      INTO r FROM public.mayorista_items mi WHERE mi.lote_id = v_lote AND upper(btrim(mi.local)) = v_loc;
    INSERT INTO public.pedidos_venta_estado AS e
      (codigo, fecha, origen, estado, armado_id, lote_id, local, prioridad, obs, legajo, nombre,
       lineas, lineas_ok, unidades, unidades_ok, faltantes, liberado_motivo, liberado_nombre, liberado_at, actualizado_at)
    VALUES (p_codigo, v_ped.fecha, 'repo',
            CASE WHEN r.pend = 0 THEN 'hecho' WHEN r.lineas_ok > 0 THEN 'aceptado' ELSE 'pendiente' END,
            NULL, v_lote, v_loc, NULL, NULL, r.legajo, r.nombre,
            r.lineas, r.lineas_ok, r.unidades, r.unidades_ok, r.faltantes, NULL, NULL, NULL, now())
    ON CONFLICT (codigo) DO UPDATE SET
      fecha = excluded.fecha, origen = excluded.origen, estado = excluded.estado, armado_id = NULL,
      lote_id = excluded.lote_id, local = excluded.local, prioridad = NULL, obs = NULL,
      legajo = excluded.legajo, nombre = excluded.nombre, lineas = excluded.lineas, lineas_ok = excluded.lineas_ok,
      unidades = excluded.unidades, unidades_ok = excluded.unidades_ok, faltantes = excluded.faltantes,
      liberado_motivo = NULL, liberado_nombre = NULL, liberado_at = NULL, actualizado_at = now();
    RETURN;
  END IF;

  -- 3) VTD cerrado por única vez
  IF EXISTS (SELECT 1 FROM public.pedidos_vtd_cerrados c WHERE c.codigo = p_codigo) THEN
    INSERT INTO public.pedidos_venta_estado AS e (codigo, fecha, origen, estado, local, actualizado_at)
    VALUES (p_codigo, v_ped.fecha, 'cerrado', 'hecho', v_loc, now())
    ON CONFLICT (codigo) DO UPDATE SET fecha = excluded.fecha, origen = 'cerrado', estado = 'hecho', armado_id = NULL,
      lote_id = NULL, local = excluded.local, legajo = NULL, nombre = NULL, lineas = 0, lineas_ok = 0,
      unidades = 0, unidades_ok = 0, faltantes = 0, liberado_motivo = NULL, liberado_nombre = NULL,
      liberado_at = NULL, actualizado_at = now();
    RETURN;
  END IF;

  DELETE FROM public.pedidos_venta_estado WHERE codigo = p_codigo;
END;
$function$;

-- La repo diaria automática no se saltea un VTD porque tuvo un armado de corte
CREATE OR REPLACE FUNCTION public.repo_auto_pedir_armado(p_token text, p_obs text, p_prioridad text DEFAULT 'normal'::text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
declare
  v_ped public.pedidos_venta%rowtype;
  v_id uuid;
  v_n integer := 0;
  v_enc integer := 0;
  v_nums integer[] := '{}';
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_prioridad is null or p_prioridad not in ('urgente', 'normal', 'baja') then
    raise exception 'Prioridad inválida' using errcode = '22023';
  end if;
  if coalesce(btrim(p_obs), '') = '' then raise exception 'Falta la observación' using errcode = '22023'; end if;

  for v_ped in
    select * from public.pedidos_venta
     where btrim(observacion) = btrim(p_obs) and motivo = 'VTD' and not coalesce(anulado, false)
       and fecha >= current_date - 7
     order by numero
  loop
    v_enc := v_enc + 1;
    if not exists (select 1 from public.pedidos_venta_items i where i.codigo = v_ped.codigo and coalesce(round(i.cantidad), 0) > 0) then
      continue;
    end if;
    -- Cualquier armado (también 'hecho'): el 02/12 se pidió a mano la repo de CFD con la misma obs
    -- y se volvieron a armar los 16 pedidos de la mañana, que ya estaban hechos.
    -- Los de corte no cuentan: son de un solo artículo (sql/cortes_pedir_armado.sql).
    if exists (select 1 from public.mayorista_armados a where a.pedido_codigo = v_ped.codigo and a.corte_articulo is null) then
      continue;
    end if;
    -- Un pedido tiene un solo armado abierto a la vez: si hay un corte abierto, no se puede crear
    if exists (select 1 from public.mayorista_armados a where a.pedido_codigo = v_ped.codigo and a.estado in ('pendiente', 'aceptado')) then
      continue;
    end if;
    insert into public.mayorista_armados (pedido_codigo, pedido_numero, cliente, cliente_nombre, prioridad, obs, creado_por)
    values (v_ped.codigo, v_ped.numero, v_ped.cliente, v_ped.cliente_nombre, p_prioridad, 'Automático · repo diaria', null)
    returning id into v_id;
    insert into public.mayorista_armados_items (armado_id, linea, articulo, descripcion, color, talle, cantidad)
    select v_id, i.linea,
           nullif(upper(regexp_replace(coalesce(i.articulo, ''), '\s', '', 'g')), ''),
           i.descripcion, i.color, i.talle, greatest(round(i.cantidad)::integer, 0)
      from public.pedidos_venta_items i
     where i.codigo = v_ped.codigo and coalesce(round(i.cantidad), 0) > 0
     order by i.linea;
    v_n := v_n + 1;
    v_nums := v_nums || v_ped.numero;
  end loop;
  return jsonb_build_object('encontrados', v_enc, 'pedidos_armado', v_n, 'pedidos', to_jsonb(v_nums));
end $function$;

-- --------------------------------------------------------------------------
-- 7. Aviso "Entraron cortes nuevos"
--    Cortes nuevos manda el stock del depósito MITO de los artículos con
--    pedidos pendientes; si un artículo estaba en 0 la vez anterior y ahora
--    tiene, queda marcado como entrado (entro_at) por 3 días.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cortes_stock_visto (
  articulo      text PRIMARY KEY,
  stock         integer NOT NULL DEFAULT 0,
  visto_at      timestamptz NOT NULL DEFAULT now(),
  entro_at      timestamptz,
  entro_stock   integer,
  descartado_at timestamptz
);
ALTER TABLE public.cortes_stock_visto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cortes_stock_visto FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.cortes_registrar_stock(p_filas jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_n integer := 0;
BEGIN
  IF NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    RAISE EXCEPTION 'No tenés permiso para ver pedidos de venta' USING ERRCODE = '42501';
  END IF;
  IF p_filas IS NULL OR jsonb_typeof(p_filas) <> 'array' THEN RETURN 0; END IF;

  WITH f AS (
    SELECT upper(regexp_replace(coalesce(x->>'a', ''), '\s', '', 'g')) AS art,
           greatest(round(coalesce((x->>'s')::numeric, 0)), 0)::integer AS st
      FROM jsonb_array_elements(p_filas) x
  ), g AS (
    SELECT art, sum(st)::integer AS st FROM f WHERE art <> '' GROUP BY art
  )
  INSERT INTO public.cortes_stock_visto AS c (articulo, stock, visto_at)
  SELECT g.art, g.st, now() FROM g
  ON CONFLICT (articulo) DO UPDATE
    SET entro_at    = CASE WHEN c.stock <= 0 AND excluded.stock > 0 THEN now() ELSE c.entro_at END,
        entro_stock = CASE WHEN c.stock <= 0 AND excluded.stock > 0 THEN excluded.stock ELSE c.entro_stock END,
        stock = excluded.stock,
        visto_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.cortes_nuevos_avisos()
RETURNS TABLE (articulo text, descripcion text, clientes integer, saldo numeric, stock integer, entro_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    RAISE EXCEPTION 'No tenés permiso para ver pedidos de venta' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.articulo, max(i.descripcion), count(DISTINCT e.cliente)::integer, sum(i.saldo), c.stock, c.entro_at
    FROM public.cortes_stock_visto c
    JOIN public.estado_pedidos_items i ON upper(btrim(i.articulo)) = c.articulo AND i.saldo > 0
    JOIN public.estado_pedidos e ON e.codigo = i.codigo
   WHERE c.entro_at >= now() - interval '3 days'
     AND c.stock > 0
     AND (c.descartado_at IS NULL OR c.descartado_at < c.entro_at)
     -- Ya se pidió el armado de ese corte: deja de avisar
     AND NOT EXISTS (SELECT 1 FROM public.mayorista_armados a
                      WHERE a.corte_articulo = c.articulo AND a.creado_at >= c.entro_at)
   GROUP BY c.articulo, c.stock, c.entro_at
   ORDER BY c.entro_at DESC
   LIMIT 30;
END;
$$;

CREATE OR REPLACE FUNCTION public.cortes_aviso_descartar(p_articulo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT (private.es_admin() OR private.tengo_permiso('pedidos_venta.view')) THEN
    RAISE EXCEPTION 'No tenés permiso para ver pedidos de venta' USING ERRCODE = '42501';
  END IF;
  UPDATE public.cortes_stock_visto SET descartado_at = now()
   WHERE articulo = upper(regexp_replace(coalesce(p_articulo, ''), '\s', '', 'g'));
END;
$$;

-- --------------------------------------------------------------------------
-- 8. Permisos de ejecución
-- --------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.pedir_armado_corte(text, jsonb, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cortes_en_armado(text)                              FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.armado_escanear_corte(uuid, text)                   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cortes_registrar_stock(jsonb)                       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cortes_nuevos_avisos()                              FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cortes_aviso_descartar(text)                        FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.corte_sumar_separado(uuid)                         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.corte_grupo_tiempo(uuid)                           FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pedir_armado_corte(text, jsonb, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cortes_en_armado(text)                              TO authenticated;
GRANT EXECUTE ON FUNCTION public.armado_escanear_corte(uuid, text)                   TO authenticated;
GRANT EXECUTE ON FUNCTION public.cortes_registrar_stock(jsonb)                       TO authenticated;
GRANT EXECUTE ON FUNCTION public.cortes_nuevos_avisos()                              TO authenticated;
GRANT EXECUTE ON FUNCTION public.cortes_aviso_descartar(text)                        TO authenticated;
