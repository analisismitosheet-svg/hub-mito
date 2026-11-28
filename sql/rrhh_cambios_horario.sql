-- =====================================================
-- Planilla de cambios de horario (28/11/2026). RR. HH. y Locales.
-- El local carga el cambio de su local (quién cubre a quién, intercambio, cambio de horario,
-- hora extra), RR. HH. lo aprueba o rechaza; al aprobarlo se actualiza la carga horaria
-- de ese día (rrhh_carga_horaria) para quien trabaja y para el cubierto.
-- Pantalla: src/pages/CambiosHorario.tsx (/cambios-horario).
-- =====================================================

-- Código de local del usuario (usuarios.local) → nombre de local de la planilla (empleados.lugar / area_sector)
create or replace function private.local_planilla(p_codigo text)
returns text language sql immutable as $$
  select case upper(coalesce(p_codigo, ''))
    when '9DEJULIO' then '9 DE JULIO'
    when 'BUSTOD' then 'BUSTOS'
    when 'CFD' then 'CF BUSTOS'
    when 'CFPO' then 'CF OLMOS'
    when 'CFR4' then 'CF RIO IV'
    when 'CFR9' then 'CF RUTA 9'
    when 'CFRA' then 'CF RIVERA'
    when 'DINOD' then 'DINO'
    when 'ESPINOD' then 'ESPINOSA'
    when 'GPAZD' then 'GRAL PAZ'
    when 'LIBERD' then 'HIPER'
    when 'MUNOZ' then 'MUÑOZ'
    when 'NVOCED' then 'NVO CENTRO'
    when 'RIVERAD' then 'RIVERA'
    when 'RUTA9D2' then 'RUTA 9'
    when 'VCPD' then 'VCP'
    when 'WALMARTD' then 'WALMART'
    when 'MARIANOMAX' then 'MARIANO MAX'
    when 'INDOD' then 'FABRICA'
    else nullif(upper(p_codigo), '')
  end
$$;

create or replace function private.mi_local_planilla()
returns text language sql stable security definer set search_path = public as $$
  select private.local_planilla(u.local) from public.usuarios u where u.id = auth.uid()
$$;

create table if not exists public.rrhh_cambios_horario (
  id bigint generated always as identity primary key,
  local text not null,
  fecha date not null,
  tipo text not null check (tipo in ('cubre', 'intercambio', 'cambio', 'extra')),
  legajo text not null,              -- quien trabaja / a quien le cambia el horario
  horario text,                      -- horario nuevo de `legajo` («10:00-14:00 17:00-21:00»); null = franco
  horas numeric(5,2) not null default 0,
  horario_antes text,                -- lo que tenía planificado (foto al cargar)
  legajo_cubierto text,              -- a quién cubre o con quién intercambia
  horario_cubierto text,             -- horario nuevo del cubierto; null = franco ese día
  horas_cubierto numeric(5,2) not null default 0,
  horario_cubierto_antes text,
  compensacion text not null default 'no_aplica' check (compensacion in ('arreglan', 'pagar', 'no_aplica')),
  observacion text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  motivo_rechazo text,
  cargado_por uuid default auth.uid(),
  cargado_at timestamptz not null default now(),
  resuelto_por uuid,
  resuelto_at timestamptz
);
create index if not exists rrhh_cambios_horario_fecha on public.rrhh_cambios_horario (fecha);
create index if not exists rrhh_cambios_horario_local on public.rrhh_cambios_horario (local, fecha);
alter table public.rrhh_cambios_horario enable row level security;

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('cambios_horario.view', 'rrhh', 'view', 'Ver los cambios de horario de todos los locales', 873),
  ('cambios_horario.cargar', 'locales', 'create', 'Cargar cambios de horario de mi local', 874)
on conflict (clave) do nothing;
insert into public.rol_permisos (rol, permiso_clave) values
  ('rr_hh', 'cambios_horario.view'), ('locales', 'cambios_horario.cargar')
on conflict do nothing;

-- Ver: RR. HH. / admin todo; el local, lo de su local
drop policy if exists rrhh_cambios_horario_ver on public.rrhh_cambios_horario;
create policy rrhh_cambios_horario_ver on public.rrhh_cambios_horario for select to authenticated
  using (private.es_rrhh() or private.tengo_permiso('cambios_horario.view')
         or (private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla()));
-- Cargar: RR. HH. / admin en cualquier local; el local solo en el suyo y siempre pendiente
drop policy if exists rrhh_cambios_horario_cargar on public.rrhh_cambios_horario;
create policy rrhh_cambios_horario_cargar on public.rrhh_cambios_horario for insert to authenticated
  with check (estado = 'pendiente' and (private.es_rrhh()
              or (private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla())));
-- Borrar: RR. HH. / admin; el local, sus pendientes
drop policy if exists rrhh_cambios_horario_borrar on public.rrhh_cambios_horario;
create policy rrhh_cambios_horario_borrar on public.rrhh_cambios_horario for delete to authenticated
  using (private.es_rrhh()
         or (estado = 'pendiente' and private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla()));
-- Modificar (aprobar/rechazar) solo por la función de abajo

-- Aprobar o rechazar (solo admin / rol rr_hh). Al aprobar actualiza la carga horaria de ese día.
create or replace function public.rrhh_resolver_cambio(p_id bigint, p_aprobar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.rrhh_cambios_horario;
begin
  if not private.es_rrhh() then raise exception 'Solo RR. HH. o el admin pueden aprobar cambios de horario'; end if;
  select * into c from public.rrhh_cambios_horario where id = p_id for update;
  if not found then raise exception 'No existe el cambio %', p_id; end if;
  if c.estado <> 'pendiente' then raise exception 'Ese cambio ya fue %', c.estado; end if;

  update public.rrhh_cambios_horario
     set estado = case when p_aprobar then 'aprobado' else 'rechazado' end,
         motivo_rechazo = case when p_aprobar then null else nullif(trim(p_motivo), '') end,
         resuelto_por = auth.uid(), resuelto_at = now()
   where id = p_id;

  if not p_aprobar then return; end if;

  -- quien trabaja
  if c.horario is null then
    delete from public.rrhh_carga_horaria where legajo = c.legajo and fecha = c.fecha;
  else
    insert into public.rrhh_carga_horaria (legajo, fecha, local, horario, horas, tipo)
    values (c.legajo, c.fecha, c.local, c.horario, c.horas, 'trabajo')
    on conflict (legajo, fecha) do update set local = excluded.local, horario = excluded.horario,
      horas = excluded.horas, tipo = 'trabajo', actualizado_por = auth.uid(), actualizado_at = now();
  end if;
  -- el cubierto / el del intercambio
  if c.legajo_cubierto is not null then
    if c.horario_cubierto is null then
      delete from public.rrhh_carga_horaria where legajo = c.legajo_cubierto and fecha = c.fecha;
    else
      insert into public.rrhh_carga_horaria (legajo, fecha, local, horario, horas, tipo)
      values (c.legajo_cubierto, c.fecha, c.local, c.horario_cubierto, c.horas_cubierto, 'trabajo')
      on conflict (legajo, fecha) do update set local = excluded.local, horario = excluded.horario,
        horas = excluded.horas, tipo = 'trabajo', actualizado_por = auth.uid(), actualizado_at = now();
    end if;
  end if;
end $$;
revoke all on function public.rrhh_resolver_cambio(bigint, boolean, text) from public, anon;
grant execute on function public.rrhh_resolver_cambio(bigint, boolean, text) to authenticated;

-- El local necesita leer la carga horaria y los legajos de su local para cargar el cambio
drop policy if exists rrhh_carga_horaria_ver_local on public.rrhh_carga_horaria;
create policy rrhh_carga_horaria_ver_local on public.rrhh_carga_horaria for select to authenticated
  using (private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla());
drop policy if exists rrhh_planilla_locales_ver_local on public.rrhh_planilla_locales;
create policy rrhh_planilla_locales_ver_local on public.rrhh_planilla_locales for select to authenticated
  using (private.tengo_permiso('cambios_horario.cargar'));

-- Legajos activos (solo legajo, nombre, local y horas: sin datos personales) para elegir quién cubre, también de otro local
create or replace function public.rrhh_legajos_activos()
returns table (legajo text, nombre text, lugar text, area_sector text, horas numeric, estado_legajo text)
language sql stable security definer set search_path = public as $$
  select e.legajo::text, e.nombre, e.lugar, e.area_sector, e.horas::numeric, e.estado_legajo
    from public.empleados e
   where e.legajo is not null
     and coalesce(e.estado_legajo, 'NOMINA ACTIVA') in ('NOMINA ACTIVA', 'PLANES ACTIVOS')
     and (private.es_rrhh() or private.tengo_permiso('cambios_horario.view') or private.tengo_permiso('cambios_horario.cargar'))
$$;
revoke all on function public.rrhh_legajos_activos() from public, anon;
grant execute on function public.rrhh_legajos_activos() to authenticated;
