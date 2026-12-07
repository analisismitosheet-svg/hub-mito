-- ============================================================================
-- Control físico · diferencias por ARTÍCULO (07/12/2026)
--
-- El picking de Recepción INDO se carga por cantidad total del artículo, sin
-- color ni talle: el reparto entre los renglones de la OC es automático. Por eso
-- faltan/sobran ya no se calculan renglón por renglón sino por artículo en la
-- factura: total del picking (todos sus renglones y OC) contra total contado
-- (incluidos los extras). Un artículo cuenta recién con todos sus renglones
-- contados. Importe = diferencia × precio promedio del artículo (ponderado).
--
-- Aplicar: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/control_fisico_por_articulo.sql
-- Idempotente.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.cf_dif_articulos(p_factura text)
RETURNS TABLE(articulo text, picking numeric, contado numeric, completo boolean,
              precio numeric, faltan numeric, sobran numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH a AS (
    SELECT l.articulo,
           sum(l.picking) AS picking,
           coalesce(sum(l.contado), 0) AS contado,
           bool_and(l.contado IS NOT NULL) AS completo,
           coalesce(sum(l.precio * l.picking) FILTER (WHERE l.precio IS NOT NULL) / nullif(sum(l.picking) FILTER (WHERE l.precio IS NOT NULL), 0),
                    avg(l.precio)) AS precio
      FROM private.cf_lineas(p_factura) l
     GROUP BY l.articulo
  )
  SELECT a.articulo, a.picking, a.contado, a.completo, a.precio,
         CASE WHEN a.completo THEN greatest(a.picking - a.contado, 0) ELSE 0 END,
         CASE WHEN a.completo THEN greatest(a.contado - a.picking, 0) ELSE 0 END
    FROM a
$$;
REVOKE ALL ON FUNCTION private.cf_dif_articulos(text) FROM anon, public;

-- ---------------------------------------------------------------- lista
CREATE OR REPLACE FUNCTION public.control_fisico_lista()
RETURNS TABLE(factura_clave text, recepcion_clave text, proveedor text, n_factura text, n_oc text,
              fecha_ingreso date, control_id uuid, estado text,
              iniciado_nombre text, iniciado_at timestamptz, terminado_nombre text, terminado_at timestamptz,
              renglones integer, para_desglosar integer, desglosados integer, controlados integer,
              unidades_picking numeric, unidades_contadas numeric,
              importe_picking numeric, faltan numeric, sobran numeric,
              faltan_importe numeric, sobran_importe numeric, con_diferencias boolean, ultimo_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT private.cf_ve() THEN RETURN; END IF;
  RETURN QUERY
  WITH fact AS (
    SELECT DISTINCT e.factura_clave AS fc
      FROM public.picking_entregas e
     WHERE e.factura_clave IS NOT NULL AND e.anulado_at IS NULL
  ),
  rec AS (
    SELECT DISTINCT ON (f.fc) f.fc, r.clave, r.proveedor, r.n_factura, r.n_oc, r.fecha_ingreso,
           bool_and(r.fecha_controlada IS NULL) OVER (PARTITION BY f.fc) AS sin_controlar
      FROM fact f
      JOIN public.recepcion_indo r ON private.factura_clave(r.proveedor, r.n_factura) = f.fc
     ORDER BY f.fc, r.fecha_ingreso DESC NULLS LAST, r.clave
  )
  SELECT rec.fc, rec.clave, rec.proveedor, rec.n_factura, rec.n_oc, rec.fecha_ingreso,
         c.id,
         CASE WHEN c.estado = 'terminado' THEN 'terminado'
              WHEN c.id IS NOT NULL AND x.controlados > 0 THEN 'en_curso'
              ELSE 'pendiente' END,
         c.iniciado_nombre, c.iniciado_at, c.terminado_nombre, c.terminado_at,
         x.renglones, x.para_desglosar, x.desglosados, x.controlados,
         x.unidades_picking, x.unidades_contadas, x.importe_picking,
         d.faltan, d.sobran, d.faltan_importe, d.sobran_importe,
         (d.faltan > 0 OR d.sobran > 0), x.ultimo_at
    FROM rec
    LEFT JOIN public.control_fisico c ON c.factura_clave = rec.fc
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS renglones,
             count(*) FILTER (WHERE l.requiere_desglose)::int AS para_desglosar,
             count(*) FILTER (WHERE l.requiere_desglose AND l.contado IS NOT NULL)::int AS desglosados,
             count(*) FILTER (WHERE l.contado IS NOT NULL)::int AS controlados,
             coalesce(sum(l.picking), 0) AS unidades_picking,
             coalesce(sum(l.contado), 0) AS unidades_contadas,
             coalesce(sum(l.picking * coalesce(l.precio, 0)), 0) AS importe_picking,
             max(l.actualizado_at) AS ultimo_at
        FROM private.cf_lineas(rec.fc) l
    ) x
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(a.faltan), 0) AS faltan,
             coalesce(sum(a.sobran), 0) AS sobran,
             coalesce(sum(a.faltan * coalesce(a.precio, 0)), 0) AS faltan_importe,
             coalesce(sum(a.sobran * coalesce(a.precio, 0)), 0) AS sobran_importe
        FROM private.cf_dif_articulos(rec.fc) a
    ) d
   WHERE c.id IS NOT NULL OR rec.sin_controlar
   ORDER BY CASE WHEN c.estado = 'terminado' THEN 1 ELSE 0 END,
            coalesce(c.terminado_at, rec.fecha_ingreso::timestamptz) DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.control_fisico_lista() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_fisico_lista() TO authenticated;

-- ---------------------------------------------------------------- terminar
CREATE OR REPLACE FUNCTION public.control_fisico_terminar(p_factura text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_ctrl public.control_fisico%ROWTYPE;
  t      record;
  d      record;
BEGIN
  IF NOT private.cf_cuenta() THEN RAISE EXCEPTION 'Sin permiso para hacer el control físico'; END IF;
  SELECT * INTO v_ctrl FROM public.control_fisico c WHERE c.factura_clave = p_factura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Todavía no se contó nada de esta factura'; END IF;
  IF v_ctrl.estado = 'terminado' THEN RAISE EXCEPTION 'Este control físico ya está terminado'; END IF;

  SELECT count(*) AS renglones,
         count(*) FILTER (WHERE l.contado IS NULL) AS sin_contar,
         coalesce(sum(l.picking), 0) AS pk,
         coalesce(sum(l.contado), 0) AS ct
    INTO t
    FROM private.cf_lineas(p_factura) l;
  IF t.renglones = 0 THEN RAISE EXCEPTION 'La factura no tiene picking'; END IF;
  IF t.sin_contar > 0 THEN RAISE EXCEPTION 'Faltan % renglón(es) por contar o desglosar', t.sin_contar; END IF;

  SELECT coalesce(sum(a.faltan), 0) AS faltan,
         coalesce(sum(a.sobran), 0) AS sobran,
         coalesce(sum(a.faltan * coalesce(a.precio, 0)), 0) AS faltan_imp,
         coalesce(sum(a.sobran * coalesce(a.precio, 0)), 0) AS sobran_imp
    INTO d
    FROM private.cf_dif_articulos(p_factura) a;

  UPDATE public.control_fisico c
     SET estado = 'terminado', terminado_por = auth.uid(), terminado_nombre = private.cf_mi_nombre(),
         terminado_at = now(), unidades_picking = t.pk, unidades_contadas = t.ct,
         faltan = d.faltan, sobran = d.sobran, faltan_importe = d.faltan_imp, sobran_importe = d.sobran_imp,
         con_diferencias = (d.faltan > 0 OR d.sobran > 0)
   WHERE c.id = v_ctrl.id;

  -- «Controlada» en Recepción INDO (el trigger recepcion_indo_firma pone quién y cuándo)
  UPDATE public.recepcion_indo r
     SET fecha_controlada = (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
   WHERE private.factura_clave(r.proveedor, r.n_factura) = p_factura
     AND r.fecha_controlada IS NULL;

  -- quien lo terminó ya lo sabe: no le aparece en la campana
  INSERT INTO public.control_fisico_vistos (control_id, usuario_id) VALUES (v_ctrl.id, auth.uid())
  ON CONFLICT DO NOTHING;
  RETURN v_ctrl.id;
END;
$$;
REVOKE ALL ON FUNCTION public.control_fisico_terminar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_fisico_terminar(text) TO authenticated;

COMMIT;
