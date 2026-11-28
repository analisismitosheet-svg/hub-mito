-- =====================================================
-- ORGANIZADOR DE TAREAS EN CADA ÁREA (28/11/2026)
--
-- El tablero de WEB (sql/tareas_tablero.sql) se replica en todas las áreas:
-- cada tarjeta guarda su área y cada persona sigue viendo solo las suyas
-- (el admin ve las de todos con selector).
-- Quién lo usa: WEB sigue con tareas.view; el resto de las áreas, el que
-- entra al área (area_<id>.view). Pantalla: /tareas/<area> (TareasTablero.tsx)
-- Idempotente.
-- =====================================================

alter table public.tareas_tablero add column if not exists area text not null default 'web';
alter table public.tareas_tablero drop constraint if exists tareas_tablero_area_ok;
alter table public.tareas_tablero add constraint tareas_tablero_area_ok check (area ~ '^[a-z0-9_]{1,40}$');
drop index if exists public.tareas_tablero_usuario;
create index if not exists tareas_tablero_area_usuario on public.tareas_tablero (area, usuario_id, estado);

-- ¿Puedo usar el organizador de esta área?
create or replace function private.tareas_puede_area(p_area text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_area = 'web' then private.tengo_permiso('tareas.view')
              else private.tengo_permiso('area_' || p_area || '.view') end
$$;
revoke all on function private.tareas_puede_area(text) from public, anon;
grant execute on function private.tareas_puede_area(text) to authenticated;

drop policy if exists tareas_tablero_crear on public.tareas_tablero;
create policy tareas_tablero_crear on public.tareas_tablero for insert to authenticated
  with check (usuario_id = auth.uid() and private.tareas_puede_area(area));

drop policy if exists tareas_tablero_editar on public.tareas_tablero;
create policy tareas_tablero_editar on public.tareas_tablero for update to authenticated
  using (usuario_id = auth.uid() or private.es_admin())
  with check ((usuario_id = auth.uid() and private.tareas_puede_area(area)) or private.es_admin());

-- Selector del admin: dueños de tarjetas de un área (sin área = todas)
drop function if exists public.tareas_tablero_duenos();
create or replace function public.tareas_tablero_duenos(p_area text default null)
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public
as $$
  select u.id, coalesce(nullif(u.nombre, ''), u.email)
  from public.usuarios u
  where private.es_admin()
    and exists (select 1 from public.tareas_tablero t
                 where t.usuario_id = u.id and (p_area is null or t.area = p_area))
  order by 2;
$$;
revoke all on function public.tareas_tablero_duenos(text) from public, anon;
grant execute on function public.tareas_tablero_duenos(text) to authenticated;
