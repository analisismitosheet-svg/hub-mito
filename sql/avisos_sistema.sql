-- Avisos del sistema para el admin (campana del hub), 02/12/2026.
--
-- Los deja el Puente (puente-sql/programador.js) con su clave cuando detecta algo
-- raro en los datos. Primer caso: un local receptor de la repo diaria sin ninguna
-- venta en el DWH un día en que los demás sí vendieron (el 01/12 CFD dejó de
-- sincronizar su Dragon con el central y la repo automática lo salteó sin avisar).
--
-- Una fila por `clave` (no se repite el mismo aviso). Sale en la campana del admin
-- hasta que lo abre (visto_at) o pasan 15 días.

create table if not exists public.avisos_sistema (
  id         uuid primary key default gen_random_uuid(),
  clave      text not null unique,
  tipo       text not null,
  titulo     text not null,
  detalle    text,
  ruta       text,
  creado_at  timestamptz not null default now(),
  visto_at   timestamptz,
  visto_por  uuid
);
alter table public.avisos_sistema enable row level security;
-- Sin políticas: solo por las funciones de abajo.
revoke all on public.avisos_sistema from anon, authenticated;

-- Puente (PUENTE_TOKEN): deja el aviso. true = nuevo, false = ya estaba.
create or replace function public.aviso_sistema_registrar_puente(
  p_token text, p_clave text, p_tipo text, p_titulo text, p_detalle text default null, p_ruta text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  insert into public.avisos_sistema (clave, tipo, titulo, detalle, ruta)
  values (left(p_clave, 300), left(p_tipo, 50), left(p_titulo, 300), left(p_detalle, 2000), left(p_ruta, 300))
  on conflict (clave) do nothing
  returning id into v_id;
  return v_id is not null;
end $$;

-- Campana del admin: los no vistos de los últimos 15 días.
create or replace function public.avisos_sistema_pendientes()
returns table(id uuid, tipo text, titulo text, detalle text, ruta text, creado_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.tipo, a.titulo, a.detalle, a.ruta, a.creado_at
    from public.avisos_sistema a
   where private.es_admin()
     and a.visto_at is null
     and a.creado_at >= now() - interval '15 days'
   order by a.creado_at
$$;

-- El admin lo abrió: deja de salir.
create or replace function public.aviso_sistema_visto(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.avisos_sistema set visto_at = now(), visto_por = auth.uid()
   where id = p_id and visto_at is null and private.es_admin()
$$;

revoke all on function public.aviso_sistema_registrar_puente(text, text, text, text, text, text) from public;
grant execute on function public.aviso_sistema_registrar_puente(text, text, text, text, text, text) to anon, authenticated;
revoke all on function public.avisos_sistema_pendientes() from public, anon;
grant execute on function public.avisos_sistema_pendientes() to authenticated;
revoke all on function public.aviso_sistema_visto(uuid) from public, anon;
grant execute on function public.aviso_sistema_visto(uuid) to authenticated;
