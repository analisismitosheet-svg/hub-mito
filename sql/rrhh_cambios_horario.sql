-- =====================================================
-- Planilla de cambios de horario (28/11/2026). RR. HH. y Locales.
-- El local carga el cambio de su local (quién cubre a quién, intercambio, cambio de horario,
-- hora extra), RR. HH. lo aprueba o rechaza; al aprobarlo se actualiza la carga horaria
-- de ese día (rrhh_carga_horaria) para quien trabaja y para el cubierto.
-- Pantalla: src/pages/CambiosHorario.tsx (/cambios-horario). Correr después sql/rrhh_cambios_horario_v2.sql.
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

-- La tabla rrhh_cambios_horario, sus políticas y rrhh_resolver_cambio pasaron a sql/rrhh_cambios_horario_v2.sql
-- (28/11/2026: hueco + varios que cubren, motivos editables y valor de la hora extra). Los permisos quedan acá:
insert into public.permisos (clave, modulo, accion, label, orden) values
  ('cambios_horario.view', 'rrhh', 'view', 'Ver los cambios de horario de todos los locales', 873),
  ('cambios_horario.cargar', 'locales', 'create', 'Cargar cambios de horario de mi local', 874)
on conflict (clave) do nothing;
insert into public.rol_permisos (rol, permiso_clave) values
  ('rr_hh', 'cambios_horario.view'), ('locales', 'cambios_horario.cargar')
on conflict do nothing;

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
