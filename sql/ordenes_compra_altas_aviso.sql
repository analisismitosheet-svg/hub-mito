-- Órdenes de compras · Aviso por Telegram de las solicitudes de alta de proveedor (10/12/2026).
-- Al pedir un alta (sql/ordenes_compra_altas_proveedor.sql) api/informe {ocAlta: id} le manda un Telegram
-- con los datos y la constancia en PDF a los contactos de ordenes_compra_config.avisar_altas
-- (agenda de «Envío informes y reportes»). Se elige en Autorizadores (solo admin del módulo);
-- arranca con el respaldo de las OC (Cecilia Giavedoni, Administración).
-- Idempotente. Ejecutar:
--   node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/ordenes_compra_altas_aviso.sql

alter table public.ordenes_compra_config add column if not exists avisar_altas uuid[] not null default '{}';
update public.ordenes_compra_config set avisar_altas = array[respaldo]
 where id = 1 and avisar_altas = '{}' and respaldo is not null;

alter table public.ordenes_compra_altas_proveedor add column if not exists aviso_at timestamptz;
alter table public.ordenes_compra_altas_proveedor add column if not exists aviso_detalle text;

create or replace function public.oc_avisar_altas_guardar(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.oc_soy_admin()) then raise exception 'Solo el admin' using errcode = '42501'; end if;
  update public.ordenes_compra_config set avisar_altas = coalesce(p_ids, '{}'), actualizada_at = now() where id = 1;
end $$;
revoke all on function public.oc_avisar_altas_guardar(uuid[]) from public, anon;
grant execute on function public.oc_avisar_altas_guardar(uuid[]) to authenticated;
