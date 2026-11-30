-- ============================================================================
-- Repo diaria → Dragon: lista de precios elegible (30/11/2026)
--
-- Hasta ahora el pedido VTD de cada local salía con la lista de su último pedido VTD
-- (LISTA1 Contado; LISTA2 MAYOR en CFR4 / R9D / VCPD). Ahora se elige en
-- Reposición diaria > Automático:
--   repo_lista  = lista para todos los locales (null = la de su último pedido VTD, como antes)
--   repo_listas = excepciones por local { "CFR4": "LISTA2", … } (mandan sobre repo_lista)
-- Las usa el Puente en la repo automática y en el botón «Cargar en Dragon».
-- Reemplaza repo_auto_guardar (sql/repo_auto_no_correr_en_el_acto.sql) y
-- repo_auto_pendiente (sql/repo_auto_feriados.sql).
-- ============================================================================

alter table public.repo_auto_config add column if not exists repo_lista  text;
alter table public.repo_auto_config add column if not exists repo_listas jsonb not null default '{}'::jsonb;

-- Arranca igual que hoy: CFR4 / R9D / VCPD con MAYOR, el resto con la de su último VTD
update public.repo_auto_config
   set repo_listas = '{"CFR4": "LISTA2", "R9D": "LISTA2", "VCPD": "LISTA2"}'::jsonb
 where id = 1 and repo_listas = '{}'::jsonb;

alter table public.repo_auto_config drop constraint if exists repo_auto_lista_ok;
alter table public.repo_auto_config add constraint repo_auto_lista_ok check (
  (repo_lista is null or repo_lista ~ '^[A-Z0-9]{1,10}$') and jsonb_typeof(repo_listas) = 'object');

create or replace function public.repo_auto_guardar(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  ahora timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
  hoy   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  c     public.repo_auto_config%rowtype;
begin
  if not private.tiene_permiso('transferencias.import') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Datos inválidos' using errcode = '22023';
  end if;
  if p ? 'cascada_params' and jsonb_typeof(p->'cascada_params') <> 'object' then
    raise exception 'Parámetros inválidos' using errcode = '22023';
  end if;
  if p ? 'repo_lista' and jsonb_typeof(p->'repo_lista') <> 'null' and coalesce(p->>'repo_lista', '') !~ '^[A-Z0-9]{1,10}$' then
    raise exception 'Lista de precios inválida' using errcode = '22023';
  end if;
  if p ? 'repo_listas' and (jsonb_typeof(p->'repo_listas') <> 'object' or exists (
       select 1 from jsonb_each(p->'repo_listas') e
        where e.key !~ '^[A-Z0-9]{1,12}$' or jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' !~ '^[A-Z0-9]{1,10}$')) then
    raise exception 'Listas por local inválidas' using errcode = '22023';
  end if;
  update public.repo_auto_config c set
    cascada_params        = case when p ? 'cascada_params' then p->'cascada_params' else c.cascada_params end,
    repo_activo           = coalesce((p->>'repo_activo')::boolean, c.repo_activo),
    repo_dias             = case when p ? 'repo_dias' then array(select distinct x::int from jsonb_array_elements_text(p->'repo_dias') x order by 1) else c.repo_dias end,
    repo_hora             = coalesce(p->>'repo_hora', c.repo_hora),
    repo_armado           = coalesce((p->>'repo_armado')::boolean, c.repo_armado),
    repo_armado_prioridad = coalesce(p->>'repo_armado_prioridad', c.repo_armado_prioridad),
    repo_lista            = case when p ? 'repo_lista' then p->>'repo_lista' else c.repo_lista end,
    repo_listas           = case when p ? 'repo_listas' then p->'repo_listas' else c.repo_listas end,
    cascada_activo        = coalesce((p->>'cascada_activo')::boolean, c.cascada_activo),
    cascada_dias          = case when p ? 'cascada_dias' then array(select distinct x::int from jsonb_array_elements_text(p->'cascada_dias') x order by 1) else c.cascada_dias end,
    cascada_hora          = coalesce(p->>'cascada_hora', c.cascada_hora),
    actualizado_por       = auth.uid(),
    actualizado_at        = now()
  where c.id = 1
  returning * into c;

  -- Pasada la hora de hoy: se da hoy por hecho (arranca el próximo día que toque)
  if (p ? 'repo_activo' or p ? 'repo_dias' or p ? 'repo_hora') and c.repo_activo
     and extract(isodow from ahora)::int = any (c.repo_dias) and to_char(ahora, 'HH24:MI') >= c.repo_hora
     and coalesce(c.repo_corrido_el, date '1900-01-01') < hoy then
    update public.repo_auto_config set repo_corrido_el = hoy, repo_fallos = 0, repo_fallo_at = null where id = 1;
  end if;
  if (p ? 'cascada_activo' or p ? 'cascada_dias' or p ? 'cascada_hora') and c.cascada_activo
     and extract(isodow from ahora)::int = any (c.cascada_dias) and to_char(ahora, 'HH24:MI') >= c.cascada_hora
     and coalesce(c.cascada_corrido_el, date '1900-01-01') < hoy then
    update public.repo_auto_config set cascada_corrido_el = hoy, cascada_fallos = 0, cascada_fallo_at = null where id = 1;
  end if;
end $$;

revoke all on function public.repo_auto_guardar(jsonb) from public, anon;
grant execute on function public.repo_auto_guardar(jsonb) to authenticated;

create or replace function public.repo_auto_pendiente(p_token text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  ahora timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
  hoy   date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  c     public.repo_auto_config%rowtype;
  toca_repo boolean;
  toca_cascada boolean;
  es_feriado boolean;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into c from public.repo_auto_config where id = 1;
  es_feriado := exists (select 1 from public.objetivos_feriados f
                        where f.fecha = hoy and (f.local is null or upper(f.local) in ('INDOD', 'POLO52')));
  toca_repo := c.repo_ahora_at is not null or (
    c.repo_activo
    and not es_feriado
    and extract(isodow from ahora)::int = any (c.repo_dias)
    and to_char(ahora, 'HH24:MI') >= c.repo_hora
    and coalesce(c.repo_corrido_el, date '1900-01-01') < hoy
    and (c.repo_fallos = 0 or c.repo_fallo_at < now() - interval '15 minutes'));
  toca_cascada := c.cascada_ahora_at is not null or (
    c.cascada_activo
    and extract(isodow from ahora)::int = any (c.cascada_dias)
    and to_char(ahora, 'HH24:MI') >= c.cascada_hora
    and coalesce(c.cascada_corrido_el, date '1900-01-01') < hoy
    and (c.cascada_fallos = 0 or c.cascada_fallo_at < now() - interval '15 minutes'));
  return jsonb_build_object(
    'hoy', hoy,
    'feriado', es_feriado,
    'params', c.cascada_params,
    'repo', jsonb_build_object('toca', toca_repo, 'forzado', c.repo_ahora_at is not null, 'ultimo', c.repo_ultimo,
                               'armado', c.repo_armado, 'prioridad', c.repo_armado_prioridad,
                               'lista', c.repo_lista, 'listas', c.repo_listas),
    'cascada', jsonb_build_object('toca', toca_cascada, 'forzado', c.cascada_ahora_at is not null, 'ultimo', c.cascada_ultimo));
end $function$;
