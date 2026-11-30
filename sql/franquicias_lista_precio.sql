-- ============================================================================
-- Franquicias → Reposición diaria automática: lista de precios por cliente (30/11/2026)
--
-- franquicias_clientes.lista_precio (por defecto LISTA2 = MAYOR, como hasta ahora) se elige
-- en el Paso 1 de Mayorista → Franquicias. La usa:
--   - el puente al armar la reposición automática: precio del link (reposicion-franquicias-auto.js)
--   - el alta en Dragon de esa reposición confirmada (sync-franquicias-dragon.js)
-- La lista queda guardada en la propuesta (franquicias_propuestas.lista) al crearla, así el
-- pedido de Dragon sale con la misma lista que vio el cliente aunque después se cambie.
-- Las propuestas manuales (origen 'manual') no cambian: siguen con LISTA2.
-- ============================================================================

alter table public.franquicias_clientes
  add column if not exists lista_precio text not null default 'LISTA2';
alter table public.franquicias_clientes drop constraint if exists franquicias_clientes_lista_ok;
alter table public.franquicias_clientes add constraint franquicias_clientes_lista_ok check (lista_precio ~ '^[A-Z0-9]{1,10}$');

alter table public.franquicias_propuestas add column if not exists lista text;

-- La automática guarda la lista del cliente al crearse
create or replace function private.franquicias_propuesta_lista()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.lista is null and coalesce(new.origen, 'manual') <> 'manual' then
    select c.lista_precio into new.lista from public.franquicias_clientes c where c.cliente_id = new.cliente_id;
  end if;
  return new;
end $$;
revoke all on function private.franquicias_propuesta_lista() from public, anon, authenticated;

drop trigger if exists franquicias_propuesta_lista on public.franquicias_propuestas;
create trigger franquicias_propuesta_lista before insert on public.franquicias_propuestas
  for each row execute function private.franquicias_propuesta_lista();

-- Guardar la lista desde el Paso 1 (aparte de franquicias_guardar_auto para no tocar su firma)
create or replace function public.franquicias_guardar_lista(p_cliente text, p_lista text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.tengo_permiso('mayorista.franquicias.view') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if coalesce(p_lista, '') !~ '^[A-Z0-9]{1,10}$' then
    raise exception 'Lista de precios inválida' using errcode = '22023';
  end if;
  update public.franquicias_clientes set lista_precio = p_lista where cliente_id = p_cliente;
  if not found then
    raise exception 'Guardá primero el cliente' using errcode = '22023';
  end if;
end $$;
revoke all on function public.franquicias_guardar_lista(text, text) from public, anon;
grant execute on function public.franquicias_guardar_lista(text, text) to authenticated;

-- Puente: + 'lista' (reemplaza la de sql/franquicias_reponer_todo.sql)
create or replace function public.franquicias_auto_pendientes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ahora timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
  ayer date := (now() at time zone 'America/Argentina/Buenos_Aires')::date - 1;
  r jsonb;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'cliente_id', c.cliente_id,
           'cliente_nombre', coalesce(cl.razon_social, c.cliente_id),
           'base', c.base,
           'sucursal', b.sucursal,
           'franquicia_nombre', coalesce(b.nombre, c.base),
           -- con "Armar ahora" sobre un día ya armado, se vuelve a armar ayer
           'desde', least(greatest(coalesce(c.auto_ultimo_hasta + 1, ayer), ayer - 6), ayer),
           'hasta', ayer,
           'forzado', c.auto_pedido_at is not null,
           'reponer_todo', c.auto_reponer_todo,
           'lista', c.lista_precio)), '[]'::jsonb)
    into r
    from public.franquicias_clientes c
    join public.franquicias_bases b on b.base = c.base
    left join lateral (
      select razon_social from public.clientes x
       where lpad(btrim(x.n_cliente), 5, '0') = c.cliente_id
       order by (x.estado = 'ACTIVO') desc limit 1) cl on true
   where cardinality(c.telefonos) > 0
     and (c.auto_pedido_at is not null
          or (c.auto_activo
              and extract(isodow from ahora)::int = any (c.auto_dias)
              and to_char(ahora, 'HH24:MI') >= c.auto_hora
              and coalesce(c.auto_ultimo_hasta, date '1900-01-01') < ayer));
  return r;
end $$;

-- Puente (alta en Dragon): + 'lista' de la propuesta (reemplaza la de sql/franquicias_pedido_polo.sql)
create or replace function public.franquicias_tomar_para_dragon(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  with tomadas as (
    update public.franquicias_propuestas p
       set dragon_enviando_at = now(), dragon_intentos = p.dragon_intentos + 1
     where p.id in (
       select id from public.franquicias_propuestas
        where dragon_enviando_at is null and dragon_intentos < 5 and coalesce(unidades_confirmadas, 0) > 0
          and ((estado = 'confirmada' and dragon_pedido is null)
               or (estado = 'en_dragon' and dragon_polo_falta and dragon_pedido_polo is null))
        order by confirmada_at limit 5 for update skip locked)
    returning p.*)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'numero', t.numero, 'franquicia', t.franquicia, 'franquicia_nombre', t.franquicia_nombre,
           'cliente_id', t.cliente_id, 'cliente_nombre', t.cliente_nombre, 'tipo', t.tipo,
           'confirmada_at', t.confirmada_at, 'comentario', t.comentario,
           'dragon_pedido', t.dragon_pedido,
           'lista', coalesce(t.lista, 'LISTA2'),
           'items', (select coalesce(jsonb_agg(jsonb_build_object(
                              'art', x.art, 'color', x.color, 'talle', x.talle, 'cantidad', x.cantidad,
                              'polo', x.polo, 'mito', x.cantidad - x.polo) order by x.orden), '[]'::jsonb)
                       from (select i.orden, i.art, i.color, i.talle, i.cantidad,
                                    least(greatest(0, i.stock_polo),
                                          greatest(0, i.cantidad - greatest(0, i.stock_mito - i.stock_polo))) as polo
                               from public.franquicias_propuesta_items i
                              where i.propuesta_id = t.id and coalesce(i.cantidad, 0) > 0) x))), '[]'::jsonb)
    into r from tomadas t;
  return r;
end $$;
