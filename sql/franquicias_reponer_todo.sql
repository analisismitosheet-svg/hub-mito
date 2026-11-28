-- Reposición diaria automática: tilde «Reponer todo lo vendido» por cliente (28/11/2026).
--   apagado (como hasta ahora): sugerido = vendido − stock del cliente (repone lo que se quedó sin stock)
--   prendido: sugerido = todo lo vendido, sin mirar el stock del cliente
-- En los dos casos el tope es el stock de MITO + Polo (lo de Polo sale como transferencia POLO52 → MITO).
-- El cálculo lo hace el puente (puente-sql/scripts/reposicion-franquicias-auto.js) con 'reponer_todo'.

alter table public.franquicias_clientes
  add column if not exists auto_reponer_todo boolean not null default false;

-- p_reponer_todo null = no lo cambia (la pantalla vieja sigue andando)
drop function if exists public.franquicias_guardar_auto(text, text, text, text[], boolean, integer[], text);

create or replace function public.franquicias_guardar_auto(
  p_cliente text, p_base text, p_sucursal text, p_telefonos text[],
  p_activo boolean, p_dias integer[], p_hora text, p_reponer_todo boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_tels text[];
  v_dias integer[];
begin
  if not private.tengo_permiso('mayorista.franquicias.view') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_base, '')), '') is null then
    raise exception 'Elegí la base de la franquicia';
  end if;
  if not exists (select 1 from public.franquicias_bases where base = btrim(p_base)) then
    raise exception 'La base % no existe', p_base;
  end if;
  if coalesce(p_hora, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    raise exception 'Hora inválida (HH:MM)';
  end if;
  select coalesce(array_agg(distinct t order by t), '{}') into v_tels
    from (select regexp_replace(x, '\D', '', 'g') t from unnest(coalesce(p_telefonos, '{}')) x) s
   where length(t) >= 8;
  select coalesce(array_agg(distinct d order by d), '{}') into v_dias
    from unnest(coalesce(p_dias, '{}')) d where d between 1 and 7;
  if p_activo and cardinality(v_tels) = 0 then
    raise exception 'Cargá al menos un teléfono para activar el envío automático';
  end if;
  if p_activo and cardinality(v_dias) = 0 then
    raise exception 'Elegí al menos un día de salida';
  end if;

  insert into public.franquicias_clientes (cliente_id, base, telefono, telefonos, auto_activo, auto_dias, auto_hora, auto_reponer_todo, creado_por)
  values (p_cliente, btrim(p_base), v_tels[1], v_tels, coalesce(p_activo, false), v_dias, p_hora, coalesce(p_reponer_todo, false), auth.uid())
  on conflict (cliente_id) do update
    set base = excluded.base, telefono = excluded.telefono, telefonos = excluded.telefonos,
        auto_activo = excluded.auto_activo, auto_dias = excluded.auto_dias, auto_hora = excluded.auto_hora,
        auto_reponer_todo = coalesce(p_reponer_todo, franquicias_clientes.auto_reponer_todo),
        auto_error = null;

  -- La sucursal de stock es de la base (todos sus clientes la comparten)
  if nullif(btrim(coalesce(p_sucursal, '')), '') is not null then
    update public.franquicias_bases set sucursal = upper(btrim(p_sucursal)) where base = btrim(p_base);
  end if;
end $$;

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
           'reponer_todo', c.auto_reponer_todo)), '[]'::jsonb)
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

revoke all on function public.franquicias_guardar_auto(text, text, text, text[], boolean, integer[], text, boolean) from public, anon;
grant execute on function public.franquicias_guardar_auto(text, text, text, text[], boolean, integer[], text, boolean) to authenticated;
