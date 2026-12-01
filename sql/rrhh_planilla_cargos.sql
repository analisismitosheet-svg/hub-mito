-- =====================================================
-- RR. HH. → Carga horaria: cargo de cada legajo en cada local (01/12/2026).
-- Maqueta aprobada: mockups/carga-horaria-cargos.html.
-- La planilla agrupa por cargo: encargado (uno) → sub encargados → cajeros → vendedores → PPP (01/12: puede haber varios sub).
-- Sin fila = vendedor (o PPP si es plan). `orden` = lugar dentro del grupo (al arrastrar
-- un legajo sobre otro se intercambian cargo, orden y horario del mes).
-- Ven: quien ve Carga horaria (y los locales, como rrhh_planilla_locales). Cambian: admin y rol rr_hh.
-- =====================================================
create table if not exists public.rrhh_planilla_cargos (
  legajo text not null,
  local text not null,
  cargo text not null check (cargo in ('enc', 'sub', 'caj', 'ven', 'ppp')),
  orden int not null default 0,
  actualizado_por uuid default auth.uid(),
  actualizado_at timestamptz not null default now(),
  primary key (legajo, local)
);
alter table public.rrhh_planilla_cargos enable row level security;

drop policy if exists rrhh_planilla_cargos_ver on public.rrhh_planilla_cargos;
create policy rrhh_planilla_cargos_ver on public.rrhh_planilla_cargos for select to authenticated
  using (private.es_admin() or private.tengo_permiso('rrhh.horarios.view') or private.tengo_permiso('rrhh.marcaciones.view'));
drop policy if exists rrhh_planilla_cargos_editar on public.rrhh_planilla_cargos;
create policy rrhh_planilla_cargos_editar on public.rrhh_planilla_cargos for all to authenticated
  using (private.es_rrhh()) with check (private.es_rrhh());
