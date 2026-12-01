-- =====================================================
-- Faltas en la carga horaria (01/12/2026)
-- Antes, al aprobar un «No viene» de la planilla de cambios de horario se borraba ese día de
-- rrhh_carga_horaria y quedaba igual que un franco (Marcaciones no sabía que tenía que venir).
-- Ahora queda una fila tipo 'falta' con el horario que tenía (horario) y horas = 0, para que no
-- sume como planificado. Las pantallas la muestran como «Falta» y la semana tipo no la pisa.
-- Reemplaza rrhh_resolver_cambio de sql/rrhh_cambios_horario_v2.sql.
-- =====================================================

alter table public.rrhh_carga_horaria drop constraint if exists rrhh_carga_horaria_tipo_check;
alter table public.rrhh_carga_horaria add constraint rrhh_carga_horaria_tipo_check
  check (tipo in ('trabajo', 'franco', 'vacaciones', 'licencia', 'falta'));

create or replace function public.rrhh_resolver_cambio(p_id bigint, p_aprobar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.rrhh_cambios_horario; k record;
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
  -- quién: si no viene queda la falta con el horario que tenía (no se borra el día)
  if c.horario_nuevo is null then
    insert into public.rrhh_carga_horaria (legajo, fecha, local, horario, horas, tipo)
    values (c.legajo, c.fecha, c.local, c.horario_antes, 0, 'falta')
    on conflict (legajo, fecha) do update set horario = excluded.horario, horas = 0, tipo = 'falta',
      actualizado_por = auth.uid(), actualizado_at = now();
  else
    insert into public.rrhh_carga_horaria (legajo, fecha, local, horario, horas, tipo)
    values (c.legajo, c.fecha, c.local, c.horario_nuevo, c.horas_nuevo, 'trabajo')
    on conflict (legajo, fecha) do update set horario = excluded.horario, horas = excluded.horas, tipo = 'trabajo',
      actualizado_por = auth.uid(), actualizado_at = now();
  end if;
  -- los que cubren (el mismo legajo, en «hace horas extra», ya quedó arriba)
  for k in select * from public.rrhh_cambios_cobertura where cambio_id = p_id and legajo <> c.legajo loop
    insert into public.rrhh_carga_horaria (legajo, fecha, local, horario, horas, tipo)
    values (k.legajo, c.fecha, coalesce(k.local, c.local), k.horario_nuevo, k.horas_nuevo, 'trabajo')
    on conflict (legajo, fecha) do update set horario = excluded.horario, horas = excluded.horas, tipo = 'trabajo',
      actualizado_por = auth.uid(), actualizado_at = now();
  end loop;
end $$;
revoke all on function public.rrhh_resolver_cambio(bigint, boolean, text) from public, anon;
grant execute on function public.rrhh_resolver_cambio(bigint, boolean, text) to authenticated;
