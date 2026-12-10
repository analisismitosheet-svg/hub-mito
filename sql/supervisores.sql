-- Locales > Supervisores (07/12/2026): réplica del Power BI SUPERVISORES (vendedores, promos, zapas CF / Converse,
-- comisiones CF). Los números salen de Dragon por el Puente SQL (accion 'supervisores', puente-sql/sql/supervisores.sql).
--
-- 1) Permiso propio. No se le asigna a ningún rol: queda para los administradores (private.es_admin pasa todos
--    los permisos) y para quien se lo den en Roles y permisos (los supervisores).
-- 2) supervisores_legajos(): puesto, cargo de la planilla (rrhh_planilla_cargos: enc/sub/caj/ven/ppp; sin fila =
--    vendedor), categoría (clasificación) y comisión de cada legajo para cruzar con el vendedor de Dragon (FVEN = legajo). Quien ve Supervisores no tiene por qué ver la nómina (empleados es solo RR. HH.):
--    la función le da únicamente esos campos.

insert into public.permisos (clave, modulo, accion, label, orden)
values ('supervisores.view', 'supervisores', 'view', 'Ver Supervisores · vendedores, promos y zapas', 1180)
on conflict (clave) do update set label = excluded.label, modulo = excluded.modulo, accion = excluded.accion;

drop function if exists public.supervisores_legajos();
create or replace function public.supervisores_legajos()
returns table (legajo text, nombre text, lugar text, puesto text, cargo text, categoria text, comision text, horas text)
language sql stable security definer
set search_path = public
as $$
  select e.legajo, e.nombre, e.lugar, e.puesto,
         (select c.cargo from public.rrhh_planilla_cargos c where c.legajo = e.legajo order by c.orden limit 1),
         e.categoria, e.comision,
         e.horas::text  -- 10/12/2026: carga horaria del contrato (h por semana), va en la columna Clasificación
  from public.empleados e
  where (private.es_admin() or private.tiene_permiso('supervisores.view'))
    and coalesce(trim(e.legajo), '') <> '';
$$;

revoke all on function public.supervisores_legajos() from public, anon;
grant execute on function public.supervisores_legajos() to authenticated;

-- 09/12/2026: el rol supervisor ve Supervisores.
insert into public.rol_permisos (rol, permiso_clave) values ('supervisor', 'supervisores.view') on conflict do nothing;
