-- ============================================================================
-- Volver a pedir el armado de un pedido = solo lo que falta (02/12/2026)
--
-- pedir_armado deja volver a pedir un pedido que cerró con faltantes (o cualquiera,
-- si es admin), pero armaba el pedido ENTERO otra vez. Ahora, si el pedido ya tuvo
-- armados hechos, el nuevo lleva por renglón: cantidad del pedido − unidades ya
-- escaneadas en esos armados. Si no queda nada, no se crea. Lo demás, igual que
-- sql/pedidos_completos.sql (de donde sale esta versión). Aplicado.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.pedir_armado(
  p_codigos   text[],
  p_prioridad text DEFAULT 'normal',
  p_obs       text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cod   text;
  v_ped   public.pedidos_venta%ROWTYPE;
  v_id    uuid;
  v_n     integer := 0;
  v_admin boolean := private.es_admin();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '28000';
  END IF;
  IF NOT private.tengo_permiso('pedidos_venta.view') THEN
    RAISE EXCEPTION 'Sin permiso para pedir el armado de pedidos' USING ERRCODE = '42501';
  END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('urgente', 'normal', 'baja') THEN
    RAISE EXCEPTION 'Prioridad inválida: urgente, normal o baja' USING ERRCODE = '22023';
  END IF;
  IF p_codigos IS NULL OR coalesce(array_length(p_codigos, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Ningún pedido seleccionado' USING ERRCODE = '22023';
  END IF;
  IF coalesce(array_length(p_codigos, 1), 0) > 100 THEN
    RAISE EXCEPTION 'Máximo 100 pedidos por pedido de armado' USING ERRCODE = '22023';
  END IF;

  FOREACH v_cod IN ARRAY p_codigos LOOP
    SELECT * INTO v_ped FROM public.pedidos_venta WHERE codigo = trim(v_cod);
    IF NOT FOUND THEN CONTINUE; END IF;
    IF v_ped.anulado THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.pedidos_venta_items i
       WHERE i.codigo = v_ped.codigo AND coalesce(round(i.cantidad), 0) > 0
    ) THEN
      CONTINUE;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.mayorista_armados a
       WHERE a.pedido_codigo = v_ped.codigo AND a.estado IN ('pendiente', 'aceptado')
    ) THEN
      CONTINUE;
    END IF;
    -- Completo (todo en verde): solo el admin lo puede volver a pedir
    IF NOT v_admin AND EXISTS (
      SELECT 1 FROM public.pedidos_venta_estado e
       WHERE e.codigo = v_ped.codigo AND e.estado = 'hecho' AND e.faltantes = 0
    ) THEN
      CONTINUE;
    END IF;

    -- Ya tuvo armado(s) hecho(s): el nuevo pide SOLO lo que quedó sin armar (02/12/2026).
    -- Antes volvía a pedir el pedido entero: el 11291 de CFR4 cerró con 1 faltante y al
    -- volver a pedirlo el piso tuvo que armar las 21 u. de nuevo.
    -- Se cruza por artículo + color + talle: los renglones del pedido se renumeran cuando
    -- se vuelve a copiar de Dragon y no coinciden con los del armado.
    CREATE TEMP TABLE IF NOT EXISTS _falta_armado (linea integer, articulo text, descripcion text, color text, talle text, falta integer) ON COMMIT DROP;
    -- WHERE true: la base rechaza DELETE sin WHERE («DELETE requires a WHERE clause», 03/12/2026)
    DELETE FROM _falta_armado WHERE true;
    INSERT INTO _falta_armado
    SELECT min(i.linea), k.art, min(i.descripcion), k.col, k.tal,
           (sum(round(i.cantidad))::integer - coalesce((
              SELECT sum(coalesce(x.escaneadas, 0)) FROM public.mayorista_armados_items x
                JOIN public.mayorista_armados ah ON ah.id = x.armado_id
               WHERE ah.pedido_codigo = v_ped.codigo AND ah.estado = 'hecho'
                 AND coalesce(x.articulo, '') = k.art
                 AND upper(btrim(coalesce(x.color, ''))) = k.col
                 AND upper(btrim(coalesce(x.talle, ''))) = k.tal), 0)::integer)
      FROM public.pedidos_venta_items i
     CROSS JOIN LATERAL (SELECT
         coalesce(nullif(upper(regexp_replace(coalesce(i.articulo, ''), '\s', '', 'g')), ''), '') AS art,
         upper(btrim(coalesce(i.color, ''))) AS col,
         upper(btrim(coalesce(i.talle, ''))) AS tal) k
     WHERE i.codigo = v_ped.codigo AND coalesce(round(i.cantidad), 0) > 0
     GROUP BY k.art, k.col, k.tal;
    DELETE FROM _falta_armado WHERE falta <= 0;
    IF NOT EXISTS (SELECT 1 FROM _falta_armado) THEN
      CONTINUE; -- ya está todo armado
    END IF;

    INSERT INTO public.mayorista_armados
      (pedido_codigo, pedido_numero, cliente, cliente_nombre, prioridad, obs, creado_por)
    VALUES
      (v_ped.codigo, v_ped.numero, v_ped.cliente, v_ped.cliente_nombre,
       p_prioridad, nullif(trim(coalesce(p_obs, '')), ''), auth.uid())
    RETURNING id INTO v_id;

    INSERT INTO public.mayorista_armados_items
      (armado_id, linea, articulo, descripcion, color, talle, cantidad)
    SELECT v_id, f.linea, nullif(f.articulo, ''), f.descripcion, nullif(f.color, ''), nullif(f.talle, ''), f.falta
      FROM _falta_armado f
     ORDER BY f.linea;

    v_n := v_n + 1;
  END LOOP;

  RETURN v_n;
END;
$$;
