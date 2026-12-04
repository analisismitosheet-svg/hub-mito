-- ============================================================================
-- Mayorista > Cortes nuevos (04/12/2026)
--
-- Leer estado_pedidos_items filtrando por saldo o artículo evalúa el RLS fila por
-- fila (~15 mil filas) y tardaba ~20 s. Estas dos funciones hacen la cuenta en la
-- base y devuelven solo lo que la pantalla muestra.
--
-- Idempotente. Aplicar: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/cortes_nuevos.sql
-- ============================================================================

-- Artículos con saldo, de más a menos unidades pendientes. p_buscar filtra por
-- código o descripción. total = cuántos artículos coinciden (sin el límite).
create or replace function public.cortes_articulos_pendientes(p_buscar text default null, p_limite integer default 5)
returns table (articulo text, descripcion text, clientes integer, pedidos integer, saldo numeric, total integer)
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_q text := nullif(upper(btrim(coalesce(p_buscar, ''))), '');
begin
  if not (private.es_admin() or private.tengo_permiso('pedidos_venta.view')) then
    raise exception 'No tenés permiso para ver pedidos de venta' using errcode = '42501';
  end if;
  return query
  with a as (
    select upper(btrim(i.articulo)) as art,
           max(i.descripcion) as descr,
           count(distinct e.cliente)::int as cli,
           count(distinct i.codigo)::int as ped,
           sum(i.saldo) as sal
      from public.estado_pedidos_items i
      join public.estado_pedidos e on e.codigo = i.codigo
     where i.saldo > 0 and coalesce(btrim(i.articulo), '') <> ''
     group by upper(btrim(i.articulo))
  )
  select a.art, a.descr, a.cli, a.ped, a.sal, (count(*) over ())::int
    from a
   where v_q is null or a.art like '%' || v_q || '%' or upper(coalesce(a.descr, '')) like '%' || v_q || '%'
   order by a.sal desc, a.cli desc, a.art
   limit greatest(coalesce(p_limite, 5), 1);
end;
$$;

-- Líneas con saldo de un artículo, con la cabecera del pedido.
create or replace function public.cortes_lineas_articulo(p_articulo text)
returns table (codigo text, numero integer, fecha date, cliente text, cliente_nombre text, motivo text,
               descripcion text, color text, color_nombre text, talle text, pedido numeric, saldo numeric)
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if not (private.es_admin() or private.tengo_permiso('pedidos_venta.view')) then
    raise exception 'No tenés permiso para ver pedidos de venta' using errcode = '42501';
  end if;
  return query
  select e.codigo, e.numero, e.fecha, e.cliente, e.cliente_nombre, e.motivo,
         i.descripcion, i.color, i.color_nombre, i.talle, i.pedido, i.saldo
    from public.estado_pedidos_items i
    join public.estado_pedidos e on e.codigo = i.codigo
   where i.saldo > 0 and upper(btrim(i.articulo)) = upper(btrim(p_articulo))
   order by e.fecha, e.numero, i.linea;
end;
$$;

revoke all on function public.cortes_articulos_pendientes(text, integer) from public, anon;
revoke all on function public.cortes_lineas_articulo(text) from public, anon;
grant execute on function public.cortes_articulos_pendientes(text, integer) to authenticated;
grant execute on function public.cortes_lineas_articulo(text) to authenticated;
