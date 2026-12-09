-- ============================================================================
-- Locales → Remitir mercadería desde transferencias (09/12/2026). Idempotente.
--
-- El local elige el destino y las transferencias pendientes que salen de él,
-- escanea prenda por prenda (picking) y emite el remito R en Dragon. Al cerrar:
--   - renglón completo            → estado 'hecho'
--   - renglón sin nada            → estado 'faltante'
--   - renglón a medias (2 de 3)   → se parte: 2 'hecho' + 1 'faltante' (renglón nuevo)
-- y queda registrado en remito_transferencia_log (remito, enviado, motivo del faltante).
--
-- El picking vive en remito_picking (no se toca transfer_items mientras se arma):
-- se guarda a cada lectura, así se puede seguir desde otro equipo, y muestra quién
-- lo está armando.
--
-- Permiso: locales.remitos.view (o admin). El usuario de local solo ve y toca lo
-- que sale de SU local (private.mis_origenes()); el admin elige el local.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.remito_picking (
  item_id     uuid PRIMARY KEY REFERENCES public.transfer_items(id) ON DELETE CASCADE,
  pickeadas   integer NOT NULL DEFAULT 0 CHECK (pickeadas >= 0),
  updated_por uuid DEFAULT auth.uid(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.remito_picking ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.remito_picking FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.remito_transferencia_log (
  id              bigserial PRIMARY KEY,
  remito          text NOT NULL,
  origen          text,
  destino         text,
  item_id         uuid REFERENCES public.transfer_items(id) ON DELETE SET NULL,
  lote_id         uuid,
  articulo        text,
  color           text,
  talle           text,
  pedido          integer,
  enviado         integer,
  motivo_faltante text,
  obs             text,
  por             uuid DEFAULT auth.uid(),
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS remito_transferencia_log_remito ON public.remito_transferencia_log (remito);
ALTER TABLE public.remito_transferencia_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.remito_transferencia_log FROM anon, authenticated;

-- Orígenes que puede remitir quien llama (o error si no tiene permiso)
CREATE OR REPLACE FUNCTION private.remito_origenes(p_origen text)
RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF private.es_admin() THEN
    RETURN private.origenes_de(upper(btrim(coalesce(p_origen, ''))));
  END IF;
  IF NOT private.tiene_permiso('locales.remitos.view') THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  RETURN private.mis_origenes();
END;
$$;
REVOKE ALL ON FUNCTION private.remito_origenes(text) FROM public, anon, authenticated;

-- ---- Renglones pendientes que salen del local (lotes de 30 días) ----
CREATE OR REPLACE FUNCTION public.remito_transferencias_pendientes(p_origen text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_origenes text[] := private.remito_origenes(p_origen);
BEGIN
  IF cardinality(v_origenes) = 0 THEN RETURN '[]'::jsonb; END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', i.id, 'lote_id', l.id, 'lote', l.nombre, 'lote_obs', coalesce(l.motivo, ''),
             'lote_creado', l.created_at, 'lote_por', coalesce(nullif(su.nombre, ''), su.email, ''),
             'destino', upper(btrim(i.destino)), 'articulo', btrim(i.articulo), 'descripcion', coalesce(i.descripcion, ''),
             'color', coalesce(btrim(i.color), ''), 'talle', coalesce(btrim(i.talle), ''), 'cantidad', i.cantidad,
             'pickeadas', coalesce(p.pickeadas, 0),
             'pick_por', CASE WHEN p.item_id IS NOT NULL THEN coalesce(nullif(pu.nombre, ''), pu.email, '') END,
             'pick_at', p.updated_at
           ) ORDER BY l.created_at DESC, i.destino, i.orden), '[]'::jsonb)
      FROM public.transfer_items i
      JOIN public.transfer_lotes l ON l.id = i.lote_id
      LEFT JOIN public.usuarios su ON su.id = l.subido_por
      LEFT JOIN public.remito_picking p ON p.item_id = i.id
      LEFT JOIN public.usuarios pu ON pu.id = p.updated_por
     WHERE l.created_at >= now() - interval '30 days'
       AND upper(btrim(coalesce(i.origen, ''))) = ANY(v_origenes)
       AND coalesce(i.estado, 'pendiente') = 'pendiente'
       AND coalesce(btrim(i.articulo), '') <> ''
       AND coalesce(i.cantidad, 0) > 0
  );
END;
$$;
REVOKE ALL ON FUNCTION public.remito_transferencias_pendientes(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remito_transferencias_pendientes(text) TO authenticated;

-- ---- Sumar / restar unidades pickeadas a un renglón ----
CREATE OR REPLACE FUNCTION public.remito_picking_mover(p_origen text, p_item uuid, p_delta integer)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_origenes text[] := private.remito_origenes(p_origen);
  v_cant integer;
  v_ya   integer;
  v_nuevo integer;
BEGIN
  IF p_delta NOT IN (-1, 1) THEN RAISE EXCEPTION 'Movimiento inválido' USING ERRCODE = '22023'; END IF;
  SELECT i.cantidad INTO v_cant
    FROM public.transfer_items i
   WHERE i.id = p_item
     AND upper(btrim(coalesce(i.origen, ''))) = ANY(v_origenes)
     AND coalesce(i.estado, 'pendiente') = 'pendiente'
   FOR UPDATE;
  IF v_cant IS NULL THEN
    RAISE EXCEPTION 'Ese renglón ya no está pendiente (lo marcaron desde otro lado).' USING ERRCODE = 'P0002';
  END IF;
  SELECT pickeadas INTO v_ya FROM public.remito_picking WHERE item_id = p_item;
  v_nuevo := coalesce(v_ya, 0) + p_delta;
  IF v_nuevo > v_cant THEN
    RAISE EXCEPTION 'De más: pidieron % y ya están', v_cant USING ERRCODE = '22023';
  END IF;
  v_nuevo := greatest(v_nuevo, 0);
  INSERT INTO public.remito_picking AS p (item_id, pickeadas) VALUES (p_item, v_nuevo)
  ON CONFLICT (item_id) DO UPDATE SET pickeadas = v_nuevo, updated_por = auth.uid(), updated_at = now();
  IF v_nuevo = 0 THEN DELETE FROM public.remito_picking WHERE item_id = p_item; END IF;
  RETURN v_nuevo;
END;
$$;
REVOKE ALL ON FUNCTION public.remito_picking_mover(text, uuid, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remito_picking_mover(text, uuid, integer) TO authenticated;

-- ---- Cerrar: marcar las transferencias con lo que salió en el remito ----
-- p_items: [{ "id": uuid, "enviado": int, "motivo": text }] con TODOS los renglones de las
-- transferencias tildadas (los que no se pickearon van con enviado 0 → faltante).
-- Los renglones que ya no están pendientes se saltean (sirve para reintentar).
CREATE OR REPLACE FUNCTION public.remito_transferencias_cerrar(p_origen text, p_remito text, p_destino text, p_obs text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_origenes text[] := private.remito_origenes(p_origen);
  f jsonb;
  it public.transfer_items%ROWTYPE;
  v_env integer;
  v_hechos integer := 0;
  v_falt integer := 0;
  v_partidos integer := 0;
  v_salteados integer := 0;
BEGIN
  IF coalesce(btrim(p_remito), '') = '' THEN RAISE EXCEPTION 'Falta el número de remito' USING ERRCODE = '22023'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No hay renglones' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) > 2000 THEN RAISE EXCEPTION 'Demasiados renglones' USING ERRCODE = '22023'; END IF;

  FOR f IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO it FROM public.transfer_items i
     WHERE i.id = (f->>'id')::uuid
       AND upper(btrim(coalesce(i.origen, ''))) = ANY(v_origenes)
       AND coalesce(i.estado, 'pendiente') = 'pendiente'
     FOR UPDATE;
    IF NOT FOUND THEN v_salteados := v_salteados + 1; CONTINUE; END IF;

    v_env := least(greatest(coalesce((f->>'enviado')::int, 0), 0), it.cantidad);

    IF v_env >= it.cantidad THEN
      UPDATE public.transfer_items SET estado = 'hecho', hecho = true, hecho_at = now(), hecho_por = auth.uid() WHERE id = it.id;
      v_hechos := v_hechos + 1;
    ELSIF v_env = 0 THEN
      UPDATE public.transfer_items SET estado = 'faltante', hecho = false, hecho_at = now(), hecho_por = auth.uid() WHERE id = it.id;
      v_falt := v_falt + 1;
    ELSE
      -- a medias: lo enviado queda hecho y el resto pasa a un renglón nuevo faltante
      UPDATE public.transfer_items SET cantidad = v_env, estado = 'hecho', hecho = true, hecho_at = now(), hecho_por = auth.uid() WHERE id = it.id;
      INSERT INTO public.transfer_items (lote_id, orden, origen, destino, articulo, descripcion, material, color, talle, tipo, cantidad,
                                         estado, hecho, hecho_at, hecho_por)
      VALUES (it.lote_id, it.orden, it.origen, it.destino, it.articulo, it.descripcion, it.material, it.color, it.talle, it.tipo,
              it.cantidad - v_env, 'faltante', false, now(), auth.uid());
      v_partidos := v_partidos + 1;
    END IF;

    INSERT INTO public.remito_transferencia_log (remito, origen, destino, item_id, lote_id, articulo, color, talle, pedido, enviado, motivo_faltante, obs)
    VALUES (btrim(p_remito), it.origen, upper(btrim(coalesce(p_destino, ''))), it.id, it.lote_id, it.articulo, it.color, it.talle,
            it.cantidad, v_env, CASE WHEN v_env < it.cantidad THEN nullif(btrim(coalesce(f->>'motivo', '')), '') END, left(p_obs, 300));

    DELETE FROM public.remito_picking WHERE item_id = it.id;
  END LOOP;

  RETURN jsonb_build_object('hechos', v_hechos, 'faltantes', v_falt, 'partidos', v_partidos, 'salteados', v_salteados);
END;
$$;
REVOKE ALL ON FUNCTION public.remito_transferencias_cerrar(text, text, text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remito_transferencias_cerrar(text, text, text, text, jsonb) TO authenticated;

COMMIT;
