-- ============================================================
-- Cortes nuevos · «Sacar armado» también para el rol mayorista
-- Ejecutar en Supabase SQL Editor. Idempotente.
--
-- armado_quitar(p_id) (sql/armado_sin_asignar_y_quitar.sql) era solo del admin.
-- Ahora quien tenga el permiso mayorista.cortes.sacar_armado (rol mayorista)
-- puede sacar un armado de CORTE que siga abierto (pendiente o aceptado).
-- Los armados comunes de Pedidos de venta y los cortes ya cerrados siguen
-- siendo solo del admin.
-- ============================================================

BEGIN;

INSERT INTO public.permisos (clave, modulo, accion, label, orden) VALUES
  ('mayorista.cortes.sacar_armado', 'mayorista', 'cortes.sacar_armado', 'Sacar armados abiertos en Cortes nuevos', 1262)
ON CONFLICT (clave) DO NOTHING;

INSERT INTO public.rol_permisos (rol, permiso_clave)
SELECT 'mayorista', 'mayorista.cortes.sacar_armado'
WHERE NOT EXISTS (
  SELECT 1 FROM public.rol_permisos
  WHERE rol = 'mayorista' AND permiso_clave = 'mayorista.cortes.sacar_armado'
);

CREATE OR REPLACE FUNCTION public.armado_quitar(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT private.es_admin() THEN
    IF NOT private.tengo_permiso('mayorista.cortes.sacar_armado') THEN
      RAISE EXCEPTION 'Solo el administrador puede sacar un armado' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.mayorista_armados a
       WHERE a.id = p_id AND a.corte_articulo IS NOT NULL AND a.estado <> 'hecho'
    ) THEN
      RAISE EXCEPTION 'Solo se pueden sacar armados de cortes que sigan abiertos' USING ERRCODE = '42501';
    END IF;
  END IF;
  DELETE FROM public.mayorista_armados WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ese armado ya no existe' USING ERRCODE = 'P0002'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.armado_quitar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.armado_quitar(uuid) TO authenticated;

COMMIT;
