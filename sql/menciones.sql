-- =====================================================
-- MENCIONES CON @ (04/12/2026)
--
-- En cualquier texto del hub que use el componente TextoConMenciones se escribe
-- @ y sale la lista de usuarios. Al guardar, la pantalla llama a mencionar():
-- queda una fila por persona mencionada, le aparece en la campana («Te
-- mencionaron») y le llega un push (api/push.ts?tipo=mencion).
-- La bandeja /menciones muestra todas las menciones de uno con el texto.
--
-- Primer uso: organizador de tareas. La tarjeta guarda a quién menciona
-- (tareas_tablero.mencionados) y esas personas la VEN (solo lectura; editar,
-- mover y borrar sigue siendo del dueño y del admin).
-- Idempotente.
-- =====================================================

-- ¿Usuario aprobado y activo? (el registro es abierto: sin esto cualquiera mencionaría)
create or replace function private.usuario_aprobado()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios u
                  where u.id = auth.uid() and u.estado = 'aprobado' and coalesce(u.activo, true))
$$;
revoke all on function private.usuario_aprobado() from public, anon;
grant execute on function private.usuario_aprobado() to authenticated;

create table if not exists public.menciones (
  id         uuid primary key default gen_random_uuid(),
  para       uuid not null references auth.users(id) on delete cascade,
  de         uuid not null references auth.users(id) on delete cascade,
  modulo     text not null check (modulo ~ '^[a-z0-9_]{1,40}$'),
  ref        text not null check (length(ref) between 1 and 100),
  ruta       text not null check (ruta ~ '^/[^/]' and length(ruta) <= 300),
  titulo     text not null check (length(titulo) between 1 and 200),
  extracto   text check (length(extracto) <= 600),
  creado_at  timestamptz not null default now(),
  visto_at   timestamptz,
  push_at    timestamptz,
  unique (para, modulo, ref)
);
create index if not exists menciones_para_pendientes on public.menciones (para, creado_at desc) where visto_at is null;
create index if not exists menciones_de_push on public.menciones (de) where push_at is null;

alter table public.menciones enable row level security;
-- Cada uno lee solo las suyas (la bandeja); se escribe solo por las funciones de abajo
drop policy if exists menciones_ver on public.menciones;
create policy menciones_ver on public.menciones for select to authenticated
  using (para = (select auth.uid()));
revoke all on public.menciones from anon, authenticated;
grant select on public.menciones to authenticated;

-- Lista para el @: usuarios aprobados y activos
create or replace function public.usuarios_mencionables()
returns table (id uuid, nombre text)
language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(btrim(u.nombre), ''), split_part(u.email, '@', 1))
    from public.usuarios u
   where private.usuario_aprobado()
     and u.estado = 'aprobado' and coalesce(u.activo, true)
   order by 2
$$;
revoke all on function public.usuarios_mencionables() from public, anon;
grant execute on function public.usuarios_mencionables() to authenticated;

-- Deja las menciones (una por persona; si ya estaba mencionada en ese registro no se repite).
-- Devuelve cuántas son nuevas (para saber si hay que mandar el push).
create or replace function public.mencionar(
  p_para uuid[], p_modulo text, p_ref text, p_ruta text, p_titulo text, p_extracto text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not private.usuario_aprobado() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if coalesce(array_length(p_para, 1), 0) > 30 then
    raise exception 'Demasiadas menciones juntas';
  end if;
  insert into public.menciones (para, de, modulo, ref, ruta, titulo, extracto)
  select distinct p, auth.uid(), p_modulo, p_ref, p_ruta, left(p_titulo, 200), left(p_extracto, 600)
    from unnest(p_para) p
    join public.usuarios u on u.id = p and u.estado = 'aprobado'
   where p is distinct from auth.uid()
  on conflict (para, modulo, ref) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.mencionar(uuid[], text, text, text, text, text) from public, anon;
grant execute on function public.mencionar(uuid[], text, text, text, text, text) to authenticated;

-- Campana: las no vistas de los últimos 30 días, con el nombre de quien mencionó
create or replace function public.menciones_pendientes()
returns table (id uuid, de_nombre text, modulo text, ruta text, titulo text, extracto text, creado_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, coalesce(nullif(btrim(u.nombre), ''), split_part(u.email, '@', 1)),
         m.modulo, m.ruta, m.titulo, m.extracto, m.creado_at
    from public.menciones m
    left join public.usuarios u on u.id = m.de
   where m.para = auth.uid() and m.visto_at is null
     and m.creado_at >= now() - interval '30 days'
   order by m.creado_at
$$;
revoke all on function public.menciones_pendientes() from public, anon;
grant execute on function public.menciones_pendientes() to authenticated;

-- Bandeja /menciones: las últimas 200, vistas o no
create or replace function public.mis_menciones()
returns table (id uuid, de_nombre text, modulo text, ref text, ruta text, titulo text, extracto text,
               creado_at timestamptz, visto_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, coalesce(nullif(btrim(u.nombre), ''), split_part(u.email, '@', 1)),
         m.modulo, m.ref, m.ruta, m.titulo, m.extracto, m.creado_at, m.visto_at
    from public.menciones m
    left join public.usuarios u on u.id = m.de
   where m.para = auth.uid()
   order by m.creado_at desc
   limit 200
$$;
revoke all on function public.mis_menciones() from public, anon;
grant execute on function public.mis_menciones() to authenticated;

-- La abrió: deja de salir en la campana (null = todas)
create or replace function public.mencion_vista(p_id uuid default null)
returns void language sql security definer set search_path = public as $$
  update public.menciones set visto_at = now()
   where para = auth.uid() and visto_at is null and (p_id is null or id = p_id)
$$;
revoke all on function public.mencion_vista(uuid) from public, anon;
grant execute on function public.mencion_vista(uuid) to authenticated;

-- api/push.ts (service role): reclama las menciones recién hechas por este usuario
-- que todavía no avisaron por push, así no se manda dos veces.
create or replace function public.menciones_reclamar_push(p_de uuid)
returns table (para uuid, de_nombre text, ruta text, titulo text, extracto text)
language sql security definer set search_path = public as $$
  with r as (
    update public.menciones m set push_at = now()
     where m.de = p_de and m.push_at is null and m.creado_at >= now() - interval '10 minutes'
    returning m.para, m.de, m.ruta, m.titulo, m.extracto
  )
  select r.para, coalesce(nullif(btrim(u.nombre), ''), split_part(u.email, '@', 1)), r.ruta, r.titulo, r.extracto
    from r left join public.usuarios u on u.id = r.de
$$;
revoke all on function public.menciones_reclamar_push(uuid) from public, anon, authenticated;
grant execute on function public.menciones_reclamar_push(uuid) to service_role;

-- ------------------------------------------------ Organizador de tareas
alter table public.tareas_tablero add column if not exists mencionados uuid[] not null default '{}';
create index if not exists tareas_tablero_mencionados on public.tareas_tablero using gin (mencionados);

-- La tarjeta la ve su dueño, el admin y los mencionados (solo lectura: update/delete no cambian)
drop policy if exists tareas_tablero_ver on public.tareas_tablero;
create policy tareas_tablero_ver on public.tareas_tablero for select to authenticated
  using (usuario_id = (select auth.uid()) or (select private.es_admin())
         or (select auth.uid()) = any (mencionados));
