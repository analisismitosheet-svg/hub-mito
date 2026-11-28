-- =====================================================
-- Cambios de horario v2 (28/11/2026) — reemplaza la tabla de sql/rrhh_cambios_horario.sql
-- (que estaba vacía). Las funciones private.local_planilla / mi_local_planilla, los permisos
-- cambios_horario.view / .cargar y rrhh_legajos_activos siguen en ese archivo.
--
-- El local (encargado, sub o cajero) carga: quién, qué día, qué pasa (se va antes, llega tarde,
-- no viene, sale un rato, cambia el horario, hace horas extra), el motivo y quién cubre el hueco
-- (puede ser más de uno). Se compara con la carga horaria: hay que cubrir todas las horas si el
-- motivo lo pide. RR. HH. / admin aprueban: se pisa la carga horaria de ese día con los horarios
-- nuevos que quedaron guardados. Motivos y valor de la hora extra los editan RR. HH. y admin.
-- Pantalla: src/pages/CambiosHorario.tsx. Maqueta: mockups/cambio-horario-carga.html.
-- =====================================================

-- ---------- Motivos (editables por RR. HH. / admin) ----------
create table if not exists public.rrhh_motivos_cambio (
  id bigint generated always as identity primary key,
  nombre text not null,
  color text not null default '#8b5cf6',
  eventos text[] not null default array['antes', 'tarde', 'falta', 'rato'],
  reemplazo boolean not null default true,     -- hay que cubrir las horas que deja
  comprobante boolean not null default false,  -- pide foto del certificado
  descuenta boolean not null default false,    -- se le descuentan las horas al que no está
  comp text not null default 'eleccion' check (comp in ('eleccion', 'pagar', 'devuelve', 'arreglan')),
  activo boolean not null default true,
  orden int not null default 0,
  creado_at timestamptz not null default now()
);
alter table public.rrhh_motivos_cambio enable row level security;
drop policy if exists rrhh_motivos_cambio_ver on public.rrhh_motivos_cambio;
create policy rrhh_motivos_cambio_ver on public.rrhh_motivos_cambio for select to authenticated
  using (private.es_rrhh() or private.tengo_permiso('cambios_horario.view') or private.tengo_permiso('cambios_horario.cargar'));
drop policy if exists rrhh_motivos_cambio_editar on public.rrhh_motivos_cambio;
create policy rrhh_motivos_cambio_editar on public.rrhh_motivos_cambio for all to authenticated
  using (private.es_rrhh()) with check (private.es_rrhh());

insert into public.rrhh_motivos_cambio (nombre, color, eventos, reemplazo, comprobante, descuenta, comp, orden)
select * from (values
  ('Médico / enfermedad', '#f87171', array['antes', 'tarde', 'falta', 'rato'], true, true, false, 'eleccion', 1),
  ('Examen / estudio', '#0ea5e9', array['antes', 'tarde', 'falta', 'rato'], true, true, false, 'eleccion', 2),
  ('Trámite', '#14b8a6', array['antes', 'tarde', 'rato'], true, false, true, 'eleccion', 3),
  ('Familiar', '#f59e0b', array['antes', 'tarde', 'falta', 'rato'], true, false, true, 'eleccion', 4),
  ('Llegada tarde (transporte)', '#fb923c', array['tarde'], false, false, true, 'eleccion', 5),
  ('Cambio de franco', '#a78bfa', array['cambio', 'falta'], true, false, false, 'devuelve', 6),
  ('Mucha gente / inventario', '#22c55e', array['extra'], false, false, false, 'pagar', 7)
) v(nombre, color, eventos, reemplazo, comprobante, descuenta, comp, orden)
where not exists (select 1 from public.rrhh_motivos_cambio);

-- ---------- Valor de la hora extra (RR. HH. / admin; el local no lo ve) ----------
-- Una fila por área y fecha desde la que rige. Fábrica se paga cada 30 min; locales, horas enteras.
create table if not exists public.rrhh_valor_hora_extra (
  id bigint generated always as identity primary key,
  area text not null check (area in ('fabrica', 'locales')),
  vigente_desde date not null,
  sem_diurna numeric(12,2) not null default 0,
  sem_nocturna numeric(12,2) not null default 0,
  finde_diurna numeric(12,2) not null default 0,   -- sábado, domingo y feriado
  finde_nocturna numeric(12,2) not null default 0,
  nocturno_desde text not null default '21:00',
  nocturno_hasta text not null default '06:00',
  cargado_por uuid default auth.uid(),
  cargado_at timestamptz not null default now(),
  unique (area, vigente_desde)
);
alter table public.rrhh_valor_hora_extra enable row level security;
drop policy if exists rrhh_valor_hora_extra_ver on public.rrhh_valor_hora_extra;
create policy rrhh_valor_hora_extra_ver on public.rrhh_valor_hora_extra for select to authenticated
  using (private.es_rrhh() or private.tengo_permiso('cambios_horario.view'));
drop policy if exists rrhh_valor_hora_extra_editar on public.rrhh_valor_hora_extra;
create policy rrhh_valor_hora_extra_editar on public.rrhh_valor_hora_extra for all to authenticated
  using (private.es_rrhh()) with check (private.es_rrhh());

-- ---------- Cambios ----------
drop function if exists public.rrhh_resolver_cambio(bigint, boolean, text);
drop table if exists public.rrhh_cambios_horario cascade;
create table public.rrhh_cambios_horario (
  id bigint generated always as identity primary key,
  local text not null,
  fecha date not null,
  legajo text not null,                       -- quién (el que no está / cambia / hace extra)
  evento text not null check (evento in ('antes', 'tarde', 'falta', 'rato', 'cambio', 'extra')),
  hora_a text,                                -- según el evento: hasta qué hora se queda, a qué hora entra, de / a
  hora_b text,
  horario_antes text,                         -- lo que tenía en la carga horaria
  horario_nuevo text,                         -- cómo le queda el día (null = no trabaja)
  horas_nuevo numeric(5,2) not null default 0,
  hueco text,                                 -- horas que deja («16:00-18:00»)
  minutos_hueco int not null default 0,
  motivo_id bigint references public.rrhh_motivos_cambio (id) on delete set null,
  motivo_nombre text,                         -- foto del motivo al cargar
  motivo_color text,
  descuenta boolean not null default false,
  comprobante_path text,                      -- foto en el bucket cambios-comprobantes
  detalle text,
  cargado_por_legajo text,                    -- encargado / sub / cajero que lo cargó
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  motivo_rechazo text,
  cargado_por uuid default auth.uid(),
  cargado_at timestamptz not null default now(),
  resuelto_por uuid,
  resuelto_at timestamptz
);
create index rrhh_cambios_horario_fecha on public.rrhh_cambios_horario (fecha);
create index rrhh_cambios_horario_local on public.rrhh_cambios_horario (local, fecha);
alter table public.rrhh_cambios_horario enable row level security;

create policy rrhh_cambios_horario_ver on public.rrhh_cambios_horario for select to authenticated
  using (private.es_rrhh() or private.tengo_permiso('cambios_horario.view')
         or (private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla()));
create policy rrhh_cambios_horario_cargar on public.rrhh_cambios_horario for insert to authenticated
  with check (estado = 'pendiente' and (private.es_rrhh()
              or (private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla())));
create policy rrhh_cambios_horario_borrar on public.rrhh_cambios_horario for delete to authenticated
  using (private.es_rrhh()
         or (estado = 'pendiente' and private.tengo_permiso('cambios_horario.cargar') and local = private.mi_local_planilla()));

-- Quién cubre (uno o varios por cambio). En «hace horas extra» va el mismo legajo con sus horas de más.
create table public.rrhh_cambios_cobertura (
  id bigint generated always as identity primary key,
  cambio_id bigint not null references public.rrhh_cambios_horario (id) on delete cascade,
  legajo text not null,
  local text,                                 -- local del que cubre
  desde text not null,
  hasta text not null,
  minutos int not null,
  comp text not null check (comp in ('pagar', 'devuelve', 'arreglan')),
  horario_antes text,
  horario_nuevo text,                         -- cómo le queda el día al que cubre
  horas_nuevo numeric(5,2) not null default 0
);
create index rrhh_cambios_cobertura_cambio on public.rrhh_cambios_cobertura (cambio_id);
create index rrhh_cambios_cobertura_legajo on public.rrhh_cambios_cobertura (legajo);
alter table public.rrhh_cambios_cobertura enable row level security;
-- Se ve y se carga junto con su cambio (las políticas del cambio se aplican en el exists)
create policy rrhh_cambios_cobertura_ver on public.rrhh_cambios_cobertura for select to authenticated
  using (exists (select 1 from public.rrhh_cambios_horario c where c.id = cambio_id));
create policy rrhh_cambios_cobertura_cargar on public.rrhh_cambios_cobertura for insert to authenticated
  with check (exists (select 1 from public.rrhh_cambios_horario c where c.id = cambio_id and c.estado = 'pendiente'
              and (private.es_rrhh() or (private.tengo_permiso('cambios_horario.cargar') and c.local = private.mi_local_planilla()))));

-- Aprobar o rechazar (solo admin / rol rr_hh). Al aprobar pisa la carga horaria de ese día.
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

  -- quién
  if c.horario_nuevo is null then
    delete from public.rrhh_carga_horaria where legajo = c.legajo and fecha = c.fecha;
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

-- Horario de un legajo un día (para el local, que solo lee la carga horaria de su local y
-- necesita ver si alguien de otro local que cubre ya trabaja a esa hora). Solo horario, sin datos personales.
create or replace function public.rrhh_horario_dia(p_legajos text[], p_fecha date)
returns table (legajo text, horario text, tipo text, local text)
language sql stable security definer set search_path = public as $$
  select ch.legajo, ch.horario, ch.tipo, ch.local
    from public.rrhh_carga_horaria ch
   where ch.fecha = p_fecha and ch.legajo = any (p_legajos)
     and (private.es_rrhh() or private.tengo_permiso('cambios_horario.view') or private.tengo_permiso('cambios_horario.cargar'))
$$;
revoke all on function public.rrhh_horario_dia(text[], date) from public, anon;
grant execute on function public.rrhh_horario_dia(text[], date) to authenticated;

-- ---------- Comprobantes (foto del certificado) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cambios-comprobantes', 'cambios-comprobantes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists cambios_comprobantes_leer on storage.objects;
drop policy if exists cambios_comprobantes_subir on storage.objects;
-- ruta: <LOCAL sin Ñ ni espacios>/<uuid>.jpg (MUÑOZ → MUNOZ, NVO CENTRO → NVO_CENTRO) — el local solo ve y sube en su carpeta
create policy cambios_comprobantes_leer on storage.objects for select to authenticated
  using (bucket_id = 'cambios-comprobantes' and (private.es_rrhh() or private.tiene_permiso('cambios_horario.view')
         or (private.tiene_permiso('cambios_horario.cargar') and split_part(name, '/', 1) = translate(private.mi_local_planilla(), 'ÑÁÉÍÓÚ ', 'NAEIOU_'))));
create policy cambios_comprobantes_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'cambios-comprobantes' and (private.es_rrhh()
              or (private.tiene_permiso('cambios_horario.cargar') and split_part(name, '/', 1) = translate(private.mi_local_planilla(), 'ÑÁÉÍÓÚ ', 'NAEIOU_'))));
