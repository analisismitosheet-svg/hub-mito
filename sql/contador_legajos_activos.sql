-- Contador de clientes -> IA Cámaras -> Caras del personal: elegir al empleado de la lista de
-- legajos activos en vez de tipear el nombre. Quien gestiona cámaras no tiene por qué ver la
-- nómina (empleados es solo RR. HH.): esta función le da únicamente legajo, nombre y lugar de
-- la gente que hoy trabaja.

CREATE OR REPLACE FUNCTION public.contador_legajos_activos()
RETURNS TABLE (legajo text, nombre text, lugar text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.legajo, e.nombre, e.lugar
  FROM public.empleados e
  WHERE (private.es_admin() OR private.tiene_permiso('contador.gestionar'))
    AND (e.estado_legajo IN ('NOMINA ACTIVA', 'PLANES ACTIVOS') OR e.estado_legajo IS NULL)
    AND coalesce(trim(e.nombre), '') <> ''
  ORDER BY e.nombre;
$$;

REVOKE ALL ON FUNCTION public.contador_legajos_activos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contador_legajos_activos() TO authenticated;
