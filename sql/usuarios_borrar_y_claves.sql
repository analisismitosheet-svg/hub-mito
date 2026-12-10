-- ---------------------------------------------------------------------------
-- Usuarios: borrar perfiles con historial + claves visibles solo para admin
-- (10/12/2026)
--
-- 1) borrar_usuario fallaba con los usuarios que tienen historial (transferencias,
--    mayorista, documentos, manuales o usuarios revisados): las FK a usuarios(id)
--    no dejan borrar la fila. Ahora:
--      - sin historial  -> se borra el perfil como antes;
--      - con historial  -> se da de baja (estado desactivado + eliminado_at) y se
--        le sacan roles y permisos; deja de verse en Usuarios pero los registros
--        viejos siguen mostrando quién los hizo.
--
-- 2) Claves: Supabase Auth guarda solo el hash, no se pueden leer. Se guarda la
--    clave que asigna el admin desde el hub (alta de cuenta de piso o "Cambiar
--    contraseña") en private.claves_usuarios, que la API no expone. Solo se
--    escribe y se lee por RPC con private.es_admin().
-- ---------------------------------------------------------------------------

ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS eliminado_at timestamptz;

CREATE TABLE IF NOT EXISTS private.claves_usuarios (
  usuario_id     uuid PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
  clave          text NOT NULL,
  actualizada_at timestamptz NOT NULL DEFAULT now(),
  actualizada_por uuid
);
ALTER TABLE private.claves_usuarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.claves_usuarios FROM PUBLIC, anon, authenticated;

-- Cambia de RETURNS void a text: hay que soltar la anterior.
DROP FUNCTION IF EXISTS public.borrar_usuario(uuid);

CREATE OR REPLACE FUNCTION public.borrar_usuario(uid uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tiene_historial boolean;
BEGIN
  IF NOT private.es_admin() THEN
    RAISE EXCEPTION 'No autorizado: se requiere ser administrador';
  END IF;
  IF uid = auth.uid() THEN
    RAISE EXCEPTION 'No podés borrarte a vos mismo';
  END IF;

  DELETE FROM public.usuario_permisos WHERE usuario_id = uid;
  DELETE FROM public.usuario_roles WHERE usuario_id = uid;
  DELETE FROM public.usuario_areas WHERE usuario_id = uid;
  DELETE FROM private.claves_usuarios WHERE usuario_id = uid;

  tiene_historial :=
       EXISTS (SELECT 1 FROM public.usuarios        WHERE revisado_por = uid)
    OR EXISTS (SELECT 1 FROM public.documentos      WHERE subido_por = uid)
    OR EXISTS (SELECT 1 FROM public.manuales        WHERE subido_por = uid)
    OR EXISTS (SELECT 1 FROM public.transfer_lotes  WHERE subido_por = uid)
    OR EXISTS (SELECT 1 FROM public.transfer_items  WHERE hecho_por = uid)
    OR EXISTS (SELECT 1 FROM public.mayorista_lotes WHERE subido_por = uid)
    OR EXISTS (SELECT 1 FROM public.mayorista_items WHERE hecho_por = uid);

  IF tiene_historial THEN
    UPDATE public.usuarios
       SET estado = 'desactivado', activo = false, eliminado_at = now()
     WHERE id = uid;
    RETURN 'baja';
  END IF;

  DELETE FROM public.usuarios WHERE id = uid;
  RETURN 'borrado';
END;
$$;

CREATE OR REPLACE FUNCTION public.guardar_clave_usuario(uid uuid, clave text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT private.es_admin() THEN
    RAISE EXCEPTION 'No autorizado: se requiere ser administrador';
  END IF;
  IF coalesce(clave, '') = '' THEN
    RAISE EXCEPTION 'Clave vacía';
  END IF;
  INSERT INTO private.claves_usuarios (usuario_id, clave, actualizada_at, actualizada_por)
  VALUES (uid, clave, now(), auth.uid())
  ON CONFLICT (usuario_id) DO UPDATE
    SET clave = excluded.clave, actualizada_at = excluded.actualizada_at, actualizada_por = excluded.actualizada_por;
END;
$$;

CREATE OR REPLACE FUNCTION public.ver_clave_usuario(uid uuid)
RETURNS TABLE (clave text, actualizada_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT private.es_admin() THEN
    RAISE EXCEPTION 'No autorizado: se requiere ser administrador';
  END IF;
  RETURN QUERY SELECT c.clave, c.actualizada_at FROM private.claves_usuarios c WHERE c.usuario_id = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.borrar_usuario(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guardar_clave_usuario(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ver_clave_usuario(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.borrar_usuario(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.guardar_clave_usuario(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ver_clave_usuario(uuid) TO authenticated;
