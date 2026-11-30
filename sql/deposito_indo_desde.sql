-- ============================================================================
-- Depósito Indo: arranca de cero desde la repo del viernes 27/11/2026 (30/11/2026)
--
-- Lo que estaba pendiente para Indo antes de eso eran pruebas. En vez de borrar
-- o marcar renglones (los locales los siguen viendo), Indo solo ve los lotes
-- cargados desde el sábado 28/11 00:00: «CASCADA 27-11» (viernes), «28-11»
-- (sábado), «29-11» (domingo) y lo que venga.
--
-- private.deposito_desde(p_deposito): desde cuándo cuenta cada depósito.
-- Lo usan Mi repo (transferencias_deposito_items), Repos Depósito
-- (deposito_transferencias) y la campana (transferencias_de_mi_ubicacion).
-- Idempotente.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.deposito_desde(p_deposito text)
RETURNS timestamptz
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE upper(coalesce(p_deposito, 'INDO'))
    WHEN 'INDO' THEN timestamptz '2026-11-28 00:00:00-03'
    ELSE timestamptz '-infinity'
  END
$$;
REVOKE ALL ON FUNCTION private.deposito_desde(text) FROM anon, public;

-- ---- Mi repo ----
CREATE OR REPLACE FUNCTION public.transferencias_deposito_items(p_deposito text DEFAULT 'INDO'::text)
 RETURNS TABLE(id uuid, lote_id uuid, lote_nombre text, lote_creado timestamp with time zone, origen text, destino text, articulo text, descripcion text, color text, talle text, cantidad integer, estado text, hecho_at timestamp with time zone, escaneadas integer, juntado_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locs text[] := private.locales_deposito(p_deposito);
BEGIN
  IF cardinality(v_locs) = 0 THEN RETURN; END IF;
  RETURN QUERY
  SELECT i.id, l.id, l.nombre, l.created_at, i.origen, i.destino, i.articulo, i.descripcion, i.color, i.talle,
         i.cantidad, coalesce(i.estado, 'pendiente'), i.hecho_at, coalesce(e.escaneadas, 0), i.juntado_at
    FROM public.transfer_lotes l
    JOIN public.transfer_items i ON i.lote_id = l.id
    LEFT JOIN public.transfer_escaneos_deposito e ON e.item_id = i.id
   WHERE l.created_at >= now() - interval '7 days'
     AND l.created_at >= private.deposito_desde(p_deposito)
     AND upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)
     AND (coalesce(i.estado, 'pendiente') = 'pendiente' OR i.hecho_at >= date_trunc('day', now() AT TIME ZONE 'America/Argentina/Cordoba') AT TIME ZONE 'America/Argentina/Cordoba')
   ORDER BY l.created_at, i.destino, i.articulo, i.color, i.talle;
END;
$function$;

-- ---- Repos Depósito ----
CREATE OR REPLACE FUNCTION public.deposito_transferencias(p_deposito text DEFAULT 'INDO'::text)
 RETURNS TABLE(id uuid, lote_id uuid, lote_nombre text, lote_motivo text, lote_creado timestamp with time zone, destino text, articulo text, descripcion text, color text, talle text, cantidad integer, estado text, hecho_at timestamp with time zone, hecho_por uuid, hecho_por_nombre text, hecho_por_legajo text, escaneadas integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locs text[] := private.locales_deposito(p_deposito);
BEGIN
  IF cardinality(v_locs) = 0 THEN RETURN; END IF;
  RETURN QUERY
  SELECT i.id, l.id, l.nombre, l.motivo, l.created_at,
         i.destino, i.articulo, i.descripcion, i.color, i.talle, i.cantidad,
         coalesce(i.estado, 'pendiente'), i.hecho_at, i.hecho_por,
         coalesce(e.nombre, u.nombre, u.email), u.legajo, coalesce(es.escaneadas, 0)
    FROM public.transfer_lotes l
    JOIN public.transfer_items i ON i.lote_id = l.id
    LEFT JOIN public.transfer_escaneos_deposito es ON es.item_id = i.id
    LEFT JOIN public.usuarios u ON u.id = i.hecho_por
    LEFT JOIN LATERAL (
      SELECT em.nombre FROM public.empleados em
       WHERE u.legajo IS NOT NULL AND em.legajo = u.legajo
       ORDER BY (em.estado_legajo IN ('NOMINA ACTIVA', 'PLANES ACTIVOS')) DESC
       LIMIT 1
    ) e ON true
   WHERE l.created_at >= now() - interval '30 days'
     AND l.created_at >= private.deposito_desde(p_deposito)
     AND upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)
   ORDER BY l.created_at DESC, i.orden;
END;
$function$;

-- ---- Campana ----
CREATE OR REPLACE FUNCTION public.transferencias_de_mi_ubicacion()
 RETURNS TABLE(lote_id uuid, nombre text, motivo text, creado_at timestamp with time zone, ubicacion text, articulos integer, unidades integer, salen integer, entran integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ubic text := coalesce(private.ubicacion_de_usuario(auth.uid()),
                          CASE WHEN private.recibe_avisos_indo(auth.uid()) THEN 'DEPOSITO INDO' END);
  v_locs text[];
BEGIN
  IF v_ubic IS NOT NULL THEN
    v_locs := private.locales_de_ubicacion(v_ubic);
    IF cardinality(v_locs) > 0 THEN
      RETURN QUERY
      SELECT l.id, l.nombre, l.motivo, l.created_at, v_ubic,
             count(*)::int,
             coalesce(sum(i.cantidad), 0)::int,
             coalesce(sum(i.cantidad) FILTER (WHERE upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)), 0)::int,
             coalesce(sum(i.cantidad) FILTER (WHERE upper(trim(coalesce(i.origen, ''))) <> ALL(v_locs)), 0)::int
        FROM public.transfer_lotes l
        JOIN public.transfer_items i ON i.lote_id = l.id
       WHERE l.created_at >= now() - interval '7 days'
         AND (v_ubic <> 'DEPOSITO INDO' OR l.created_at >= private.deposito_desde('INDO'))
         AND coalesce(i.estado, 'pendiente') = 'pendiente'
         AND (upper(trim(coalesce(i.origen, ''))) = ANY(v_locs) OR private.transfer_local_base(i.destino) = ANY(v_locs))
       GROUP BY l.id, l.nombre, l.motivo, l.created_at
       ORDER BY l.created_at;
    END IF;
  END IF;

  IF private.recibe_avisos_polo52(auth.uid()) THEN
    v_locs := private.origenes_polo52();
    RETURN QUERY
    SELECT l.id, l.nombre, l.motivo, l.created_at, 'POLO 52'::text,
           count(*)::int,
           coalesce(sum(i.cantidad), 0)::int,
           coalesce(sum(i.cantidad), 0)::int,
           0
      FROM public.transfer_lotes l
      JOIN public.transfer_items i ON i.lote_id = l.id
     WHERE l.created_at >= now() - interval '7 days'
       AND coalesce(i.estado, 'pendiente') = 'pendiente'
       AND upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)
     GROUP BY l.id, l.nombre, l.motivo, l.created_at
     ORDER BY l.created_at;
  END IF;
END;
$function$;

COMMIT;
