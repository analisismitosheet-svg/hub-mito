-- ============================================================================
-- Pedidos de venta: marca «Separado» por línea (04/12/2026)
--
-- Al lado de la cantidad de cada línea, el admin y quien tenga el permiso
-- `pedidos_venta.separar` (Nahuel, puesto3indo@gmail.com) tildan si ya separaron
-- esa mercadería. Es una marca informativa: NO toca armados, repos,
-- pedidos_venta_estado ni Eficiencia.
--
-- Va por SKU (artículo + color + talle), no por número de línea: el sync de
-- Dragonfish re-sincroniza pedidos_venta_items con DELETE + INSERT y renumera
-- (igual que pedidos_venta_lineas_ok.sql). Se recibe el SKU directo para que
-- también funcione en pedidos viejos cuyos renglones se leen en vivo de Dragon.
--
-- Idempotente. Aplicar: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/pedidos_venta_separado.sql
-- ============================================================================

insert into public.permisos (clave, modulo, accion, label, orden)
values ('pedidos_venta.separar', 'mayorista', 'editar', 'Marcar líneas separadas en pedidos de venta', 1262)
on conflict (clave) do nothing;

-- Se lo damos a Nahuel (puesto3); después se puede dar o sacar desde Roles > Por persona
insert into public.usuario_permisos (usuario_id, permiso_clave, efecto)
select u.id, 'pedidos_venta.separar', 'grant'
  from public.usuarios u
 where lower(u.email) = 'puesto3indo@gmail.com'
on conflict (usuario_id, permiso_clave) do update set efecto = 'grant';

create table if not exists public.pedidos_venta_separado (
  codigo          text not null,
  articulo        text not null,
  color           text not null default '',
  talle           text not null default '',
  marcado_por     uuid default auth.uid(),
  marcado_nombre  text,
  marcado_at      timestamptz not null default now(),
  primary key (codigo, articulo, color, talle)
);

alter table public.pedidos_venta_separado enable row level security;

-- Leer: quien ve pedidos de venta. Escribir: sólo por la función de abajo.
drop policy if exists pedidos_venta_separado_leer on public.pedidos_venta_separado;
create policy pedidos_venta_separado_leer on public.pedidos_venta_separado
  for select to authenticated
  using (private.es_admin() or private.tengo_permiso('pedidos_venta.view'));

revoke all on public.pedidos_venta_separado from anon;
revoke insert, update, delete on public.pedidos_venta_separado from authenticated;
grant select on public.pedidos_venta_separado to authenticated;

-- Cantidad separada (04/12/2026): no siempre se separa todo. null = la línea entera
-- (marcas hechas antes de tener cantidad).
alter table public.pedidos_venta_separado add column if not exists cantidad integer;

drop function if exists public.marcar_separado_pedido(text, text, text, text, boolean);

-- p_cantidad > 0 guarda (o cambia) lo separado; 0 o null lo borra.
create or replace function public.marcar_separado_pedido(
  p_codigo text, p_articulo text, p_color text, p_talle text, p_cantidad integer
)
returns void language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_art text := upper(btrim(coalesce(p_articulo, '')));
  v_col text := upper(btrim(coalesce(p_color, '')));
  v_tal text := upper(btrim(coalesce(p_talle, '')));
begin
  if not (private.es_admin() or private.tengo_permiso('pedidos_venta.separar')) then
    raise exception 'No tenés permiso para marcar líneas separadas' using errcode = '42501';
  end if;
  if v_art = '' then
    raise exception 'Falta el artículo';
  end if;
  if not exists (select 1 from public.pedidos_venta where codigo = p_codigo) then
    raise exception 'El pedido % no existe', p_codigo;
  end if;
  if coalesce(p_cantidad, 0) < 0 then
    raise exception 'La cantidad no puede ser negativa';
  end if;
  if coalesce(p_cantidad, 0) > 0 then
    insert into public.pedidos_venta_separado (codigo, articulo, color, talle, cantidad, marcado_por, marcado_nombre)
    values (p_codigo, v_art, v_col, v_tal, p_cantidad, auth.uid(),
            (select coalesce(u.nombre, u.email) from public.usuarios u where u.id = auth.uid()))
    on conflict (codigo, articulo, color, talle) do update
      set cantidad = excluded.cantidad, marcado_por = excluded.marcado_por,
          marcado_nombre = excluded.marcado_nombre, marcado_at = now();
  else
    delete from public.pedidos_venta_separado
     where codigo = p_codigo and articulo = v_art and color = v_col and talle = v_tal;
  end if;
end;
$$;

revoke all on function public.marcar_separado_pedido(text, text, text, text, integer) from public, anon;
grant execute on function public.marcar_separado_pedido(text, text, text, text, integer) to authenticated;
