-- ============================================================================
-- Cascada: descontar del donante lo que ya tiene pedido en lotes anteriores (30/11/2026)
--
-- El lunes 30/11 Indo tenía que repartir más de lo que tenía: las cascadas 27-11, 28-11
-- y 29-11 se calcularon las tres con el mismo stock de Dragon, porque Indo carga los
-- remitos recién el día de la repo (hoy 11:29 a 12:05). Ej.: VS263501 21 S, stock 6,
-- pedido 3 + 6 = 9; RU265107 05 L, stock 6, pedido 8.
--
-- El Puente (cascada.js) resta del stock de cada donante las unidades que siguen
-- PENDIENTES en lotes de los últimos 7 días con ese origen (todavía no salieron, así que
-- Dragon las sigue contando). Lo marcado hecho/faltante ya no se resta: hecho va casi
-- pegado al remito en Dragon. Indo solo desde private.deposito_desde('INDO') (lo anterior
-- eran pruebas). Idempotente.
-- ============================================================================

-- Devuelve un jsonb (no una tabla): la API corta las tablas en 1000 filas y son más.
drop function if exists public.cascada_pendientes_puente(text);
create or replace function public.cascada_pendientes_puente(p_token text)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $$
declare
  v_indo text[] := private.locales_deposito('INDO');
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  return coalesce((
  select jsonb_agg(jsonb_build_object('origen', x.origen, 'articulo', x.articulo, 'color', x.color,
                                      'talle', x.talle, 'unidades', x.unidades))
    from (
  select upper(trim(i.origen)) as origen, trim(i.articulo) as articulo, trim(coalesce(i.color, '')) as color,
         trim(coalesce(i.talle, '')) as talle, sum(i.cantidad)::int as unidades
    from public.transfer_lotes l
    join public.transfer_items i on i.lote_id = l.id
   where l.created_at >= now() - interval '7 days'
     and coalesce(i.estado, 'pendiente') = 'pendiente'
     and coalesce(i.cantidad, 0) > 0
     and coalesce(trim(i.origen), '') <> ''
     and (upper(trim(i.origen)) <> all(v_indo) or l.created_at >= private.deposito_desde('INDO'))
   group by 1, 2, 3, 4
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.cascada_pendientes_puente(text) from public;
grant execute on function public.cascada_pendientes_puente(text) to anon, authenticated;
