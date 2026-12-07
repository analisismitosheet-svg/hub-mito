-- =====================================================
-- ORGANIZADOR DE TAREAS: TABLERO COMPARTIDO POR ÁREA (07/12/2026)
--
-- Antes cada persona veía solo sus tarjetas (p. ej. un usuario del rol
-- compras no veía las de sus compañeros en el organizador de Compras).
-- Ahora el que puede usar el organizador de un área (WEB: tareas.view; el
-- resto: area_<id>.view, ver private.tareas_puede_area) ve TODAS las tarjetas
-- de esa área. Editar, mover y borrar sigue siendo del dueño y del admin.
-- Los mencionados siguen viendo la tarjeta aunque no entren a esa área.
-- El selector «De quién» deja de ser solo del admin.
-- Idempotente.
-- =====================================================

drop policy if exists tareas_tablero_ver on public.tareas_tablero;
create policy tareas_tablero_ver on public.tareas_tablero for select to authenticated
  using (usuario_id = (select auth.uid()) or (select private.es_admin())
         or (select auth.uid()) = any (mencionados)
         or private.tareas_puede_area(area));

-- Selector «De quién»: dueños de tarjetas de un área.
-- Admin: cualquier área (sin área = todas). Resto: solo un área que pueda usar.
create or replace function public.tareas_tablero_duenos(p_area text default null)
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public
as $$
  select u.id, coalesce(nullif(u.nombre, ''), u.email)
  from public.usuarios u
  where (private.es_admin() or (p_area is not null and private.tareas_puede_area(p_area)))
    and exists (select 1 from public.tareas_tablero t
                 where t.usuario_id = u.id and (p_area is null or t.area = p_area))
  order by 2;
$$;
revoke all on function public.tareas_tablero_duenos(text) from public, anon;
grant execute on function public.tareas_tablero_duenos(text) to authenticated;
