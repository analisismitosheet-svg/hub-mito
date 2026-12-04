-- =====================================================================
-- Órdenes de compras · Respaldo a una sola persona (04/12/2026)
--
-- Antes, cuando el subtipo, el tipo y el historial no daban a nadie, la financiera les llegaba
-- a TODOS los tildados juntos (OC 15557, Servicios › Mantenimiento: Cecilia, Diego, Esteban y
-- Facundo a la vez). Ahora le llega a una sola persona: `ordenes_compra_config.respaldo`
-- (se elige en Autorizadores; arranca con Cecilia Giavedoni). Si esa no está tildada/activa,
-- al primer tildado por nombre. Los demás tildados quedan en `resto`: si nadie responde en
-- `horas_espera`, oc_ampliar_avisos() les manda a ellos, como con los elegidos del árbol.
--
--   node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/ordenes_compra_respaldo.sql
-- =====================================================================

alter table public.ordenes_compra_config add column if not exists respaldo uuid;

update public.ordenes_compra_config
   set respaldo = '05e9cbe1-a002-4d64-abb5-6ccbd2fdab87'  -- Cecilia Giavedoni
 where id = 1 and respaldo is null;

create or replace function private.oc_destinatarios(p_numero int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  cfg public.ordenes_compra_config;
  s public.ordenes_compra_subtipos;
  regla jsonb;
  motivo text;
  todos jsonb;
  agenda jsonb;
  elegido jsonb;
begin
  select * into o from public.ordenes_compra where numero = p_numero;
  select * into cfg from public.ordenes_compra_config where id = 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'telefono', c.telefono) order by c.nombre), '[]')
    into todos from public.informes_contactos c where c.id = any (cfg.autorizadores) and c.activo;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'telefono', c.telefono) order by c.nombre), '[]')
    into agenda from public.informes_contactos c where c.activo;

  -- 1. Elegidos del subtipo
  if o.subtipo_id is not null then
    select * into s from public.ordenes_compra_subtipos where id = o.subtipo_id;
    if cardinality(s.autorizadores) > 0 then
      select coalesce(jsonb_agg(x), '[]') into elegido from jsonb_array_elements(agenda) x where (x ->> 'id')::uuid = any (s.autorizadores);
      motivo := format('elegido por el admin para %s › %s', o.tipo, s.nombre);
    end if;
  end if;
  -- 2. Elegidos del tipo (el subtipo vacío hereda)
  if coalesce(jsonb_array_length(elegido), 0) = 0 and cfg.reglas ? ('tipo:' || o.tipo) then
    select coalesce(jsonb_agg(x), '[]') into elegido from jsonb_array_elements(agenda) x
     where cfg.reglas -> ('tipo:' || o.tipo) ? (x ->> 'id');
    motivo := format('elegido por el admin para %s%s', o.tipo, case when s.id is not null then format(' (%s hereda del tipo)', s.nombre) else '' end);
  end if;
  -- 3. Historial del tipo
  if coalesce(jsonb_array_length(elegido), 0) = 0 and cfg.reparto_auto then
    regla := public.oc_reparto() -> 'tipo' -> o.tipo;
    if regla is not null then
      select coalesce(jsonb_agg(x), '[]') into elegido from jsonb_array_elements(todos) x
       where private.oc_clave_nombre(x ->> 'nombre') = regla ->> 'quien';
      motivo := format('de las OC de %s, %s autorizó %s de %s', o.tipo, initcap(regla ->> 'quien'), regla ->> 'n', regla ->> 'de');
    end if;
  end if;
  -- 4. Respaldo: UNA persona (la elegida en Autorizadores; si no está tildada, el primer tildado)
  if coalesce(jsonb_array_length(elegido), 0) = 0 then
    select coalesce(jsonb_agg(x), '[]') into elegido from jsonb_array_elements(todos) x where (x ->> 'id')::uuid = cfg.respaldo;
    if jsonb_array_length(elegido) = 0 and jsonb_array_length(todos) > 0 then
      elegido := jsonb_build_array(todos -> 0);
    end if;
    motivo := format('%s no tiene a nadie elegido: va al respaldo', o.tipo || coalesce(' › ' || s.nombre, ''));
  end if;

  return jsonb_build_object('contactos', elegido, 'motivo', motivo,
    'resto', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(todos) x where not (elegido @> jsonb_build_array(x))),
    'horas', cfg.horas_espera);
end $$;

-- Elegir el respaldo (solo admin del módulo). null = el primer tildado.
create or replace function public.oc_respaldo_guardar(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.oc_soy_admin()) then raise exception 'Solo el admin' using errcode = '42501'; end if;
  update public.ordenes_compra_config set respaldo = p_id, actualizada_at = now() where id = 1;
end $$;
revoke all on function public.oc_respaldo_guardar(uuid) from public, anon;
grant execute on function public.oc_respaldo_guardar(uuid) to authenticated;
