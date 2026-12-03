-- ============================================================================
-- Eficiencia / Estadística VTD sin las franquicias (03/12/2026)
--
-- La reposición automática de la franquicia (01140 Argentina S.R.L., tabla
-- franquicias_clientes) carga en Dragon pedidos con motivo VTD («VIENE DE LOCALES ...
-- REPARTO»). No son repo diaria de locales: no cuentan para la estadística VTD, el
-- avance VTD ni el detalle de no mandados. Se excluye todo cliente de
-- franquicias_clientes (si se suma otra franquicia, queda afuera sola).
--
-- Parchea el cuerpo vivo de las 3 funciones (el mismo cambio ya está en
-- sql/estadistica_vtd.sql, sql/avance_vtd_rep.sql y sql/vtd_no_mandados_det.sql).
-- Idempotente. Aplicado.
-- ============================================================================

DO $do$
DECLARE
  v_f    text;
  v_def  text;
  v_old  text;
  v_new  text;
BEGIN
  FOR v_f, v_old, v_new IN
    SELECT * FROM (VALUES
      ('estadistica_vtd',
       $s$WHERE p.motivo = 'VTD' AND p.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(p.anulado, false)$s$,
       $s$WHERE p.motivo = 'VTD' AND p.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(p.anulado, false)
       AND NOT EXISTS (SELECT 1 FROM public.franquicias_clientes fc WHERE fc.cliente_id = btrim(p.cliente))$s$),
      ('vtd_no_mandados_det',
       $s$WHERE p.motivo = 'VTD' AND p.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(p.anulado, false)$s$,
       $s$WHERE p.motivo = 'VTD' AND p.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(p.anulado, false)
       AND NOT EXISTS (SELECT 1 FROM public.franquicias_clientes fc WHERE fc.cliente_id = btrim(p.cliente))$s$),
      ('avance_vtd_rep',
       $s$WHERE pv.motivo IN ('VTD', 'REP') AND pv.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(pv.anulado, false)$s$,
       $s$WHERE pv.motivo IN ('VTD', 'REP') AND pv.fecha BETWEEN p_desde AND p_hasta AND NOT coalesce(pv.anulado, false)
       AND NOT (pv.motivo = 'VTD' AND EXISTS (SELECT 1 FROM public.franquicias_clientes fc WHERE fc.cliente_id = btrim(pv.cliente)))$s$)
    ) t(f, o, n)
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_f;
    IF v_def IS NULL THEN RAISE EXCEPTION 'No existe %', v_f; END IF;
    IF position('franquicias_clientes' IN v_def) > 0 THEN
      RAISE NOTICE '% ya excluye franquicias', v_f;
      CONTINUE;
    END IF;
    IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
      RAISE EXCEPTION '% : el filtro no aparece exactamente una vez', v_f;
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END LOOP;
END
$do$;
