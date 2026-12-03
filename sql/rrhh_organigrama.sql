-- =====================================================
-- RR. HH. → Organigrama empresarial (03/12/2026). Maqueta: mockups/organigrama-empresarial.html.
--
-- Un organigrama de puestos por lugar (Depósito, Fábrica, Polo 52). Los locales no van acá:
-- su organigrama sale de los cargos de Carga horaria (rrhh_planilla_cargos).
-- A cada legajo (de cualquier lugar, locales incluidos) se le asignan áreas a cargo y tareas.
-- Tareas de un legajo = las propias + las de cada área a cargo + las del puesto.
--
-- rrhh_org_puestos         puesto (lugar, nombre, de quién depende, cantidad prevista, tareas del puesto)
-- rrhh_org_puesto_legajos  quién ocupa cada puesto
-- rrhh_org_areas           catálogo de áreas, con las tareas que trae cada una (lo maneja RR. HH.)
-- rrhh_org_legajo_areas    áreas a cargo de cada legajo
-- rrhh_org_tareas          tareas propias de un legajo (frecuencia, hecha)
-- rrhh_org_personal()      legajos activos con lo justo para el árbol (+ cargos en locales),
--                          para quien tiene rrhh.organigrama.view sin ver Empleados.
--                          Los datos personales de la tarjeta se leen de empleados (su RLS).
--
-- Ven: rrhh.organigrama.view (rol rr_hh) y admin. Cambian: admin y rol rr_hh (private.es_rrhh()).
-- Idempotente.
-- =====================================================

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('rrhh.organigrama.view', 'rrhh', 'view', 'Ver el organigrama empresarial', 880)
on conflict (clave) do nothing;
insert into public.rol_permisos (rol, permiso_clave) values ('rr_hh', 'rrhh.organigrama.view')
on conflict do nothing;

create table if not exists public.rrhh_org_puestos (
  id bigint generated always as identity primary key,
  lugar text not null check (lugar in ('DEPOSITO', 'FABRICA', 'POLO52')),
  nombre text not null check (length(trim(nombre)) > 0),
  padre_id bigint references public.rrhh_org_puestos (id) on delete set null,
  cantidad int not null default 1 check (cantidad between 1 and 200),
  color text not null default '#0ea5e9' check (color ~ '^#[0-9a-fA-F]{6}$'),
  tareas text[] not null default '{}',
  orden int not null default 0,
  actualizado_por uuid default auth.uid(),
  actualizado_at timestamptz not null default now()
);
create index if not exists rrhh_org_puestos_lugar on public.rrhh_org_puestos (lugar);

create table if not exists public.rrhh_org_puesto_legajos (
  puesto_id bigint not null references public.rrhh_org_puestos (id) on delete cascade,
  legajo text not null,
  creado_at timestamptz not null default now(),
  primary key (puesto_id, legajo)
);
create index if not exists rrhh_org_puesto_legajos_legajo on public.rrhh_org_puesto_legajos (legajo);

create table if not exists public.rrhh_org_areas (
  nombre text primary key check (length(trim(nombre)) > 0),
  color text not null default '#0ea5e9' check (color ~ '^#[0-9a-fA-F]{6}$'),
  tareas text[] not null default '{}',
  actualizado_at timestamptz not null default now()
);

create table if not exists public.rrhh_org_legajo_areas (
  legajo text not null,
  area text not null references public.rrhh_org_areas (nombre) on update cascade on delete cascade,
  creado_at timestamptz not null default now(),
  primary key (legajo, area)
);

create table if not exists public.rrhh_org_tareas (
  id bigint generated always as identity primary key,
  legajo text not null,
  texto text not null check (length(trim(texto)) > 0),
  frecuencia text not null default 'Diaria' check (frecuencia in ('Diaria', 'Semanal', 'Mensual', 'Única')),
  hecha boolean not null default false,
  hecha_at timestamptz,
  creado_por uuid default auth.uid(),
  creado_at timestamptz not null default now()
);
create index if not exists rrhh_org_tareas_legajo on public.rrhh_org_tareas (legajo);

do $$
declare t text;
begin
  foreach t in array array['rrhh_org_puestos', 'rrhh_org_puesto_legajos', 'rrhh_org_areas', 'rrhh_org_legajo_areas', 'rrhh_org_tareas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.es_admin() or private.tengo_permiso(''rrhh.organigrama.view''))', t || '_ver', t);
    execute format('drop policy if exists %I on public.%I', t || '_editar', t);
    execute format('create policy %I on public.%I for all to authenticated using (private.es_rrhh()) with check (private.es_rrhh())', t || '_editar', t);
  end loop;
end $$;

-- Áreas de arranque (RR. HH. las cambia desde la pantalla)
insert into public.rrhh_org_areas (nombre, color, tareas) values
  ('Expedición', '#3b82f6', array['Controlar que salgan todos los bultos del día']),
  ('Recepción', '#06b6d4', array['Cotejar remito contra lo recibido']),
  ('Stock y conteos', '#a855f7', array['Conteos cíclicos']),
  ('Picking', '#22c55e', '{}'),
  ('Mapeo', '#eab308', '{}'),
  ('RMA', '#ef4444', '{}'),
  ('Logística', '#14b8a6', '{}'),
  ('Compras', '#f97316', '{}'),
  ('Mantenimiento', '#84cc16', '{}'),
  ('Seguridad e higiene', '#ec4899', '{}'),
  ('Caja', '#f59e0b', '{}'),
  ('Vidrieras', '#6366f1', '{}')
on conflict (nombre) do nothing;

-- Legajos activos para el árbol. Devuelve un array (sin el tope de 1000 filas de PostgREST).
create or replace function public.rrhh_org_personal()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not (private.es_admin() or private.tengo_permiso('rrhh.organigrama.view')) then
    raise exception 'Sin permiso para ver el organigrama';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'legajo', trim(e.legajo::text),
      'nombre', e.nombre,
      'lugar', upper(trim(coalesce(e.lugar, ''))),
      'sector', upper(trim(coalesce(e.area_sector, ''))),
      'ubicacion', e.ubicacion,
      'horas', e.horas,
      'plan', upper(coalesce(e.estado_legajo, '')) = 'PLANES ACTIVOS',
      'cargos', (select coalesce(jsonb_agg(jsonb_build_object('local', c.local, 'cargo', c.cargo, 'orden', c.orden)), '[]'::jsonb)
                   from public.rrhh_planilla_cargos c where c.legajo = trim(e.legajo::text))
    ) order by e.nombre)
    from public.empleados e
    where e.legajo is not null
      and (e.estado_legajo in ('NOMINA ACTIVA', 'PLANES ACTIVOS') or e.estado_legajo is null)
  ), '[]'::jsonb);
end $$;
revoke all on function public.rrhh_org_personal() from public, anon;
grant execute on function public.rrhh_org_personal() to authenticated;

-- La foto del legajo también la ve quien ve el organigrama
drop policy if exists legajos_fotos_leer on storage.objects;
create policy legajos_fotos_leer on storage.objects for select to authenticated
  using (bucket_id = 'legajos-fotos' and (private.es_rrhh() or private.tiene_permiso('rrhh.horarios.view')
    or private.tiene_permiso('rrhh.marcaciones.view') or private.tiene_permiso('rrhh.organigrama.view')));
