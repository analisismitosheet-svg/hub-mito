-- Órdenes de compras: la OC con tilde «Esta OC va a Dragon» se crea en Dragon AL GUARDARLA,
-- esté o no autorizada (decisión del 10/12/2026: antes esperaba la autorización, ver
-- sql/ordenes_compra_dragon_auto.sql, y las OC de Compras quedaban días sin estar en Dragon).
-- - Trigger antes de insertar/actualizar: si tiene tilde Dragon, no es importada ni está cancelada,
--   tiene todos los datos (private.oc_falta_dragon) y todavía no se mandó, queda «pendiente» y el
--   puente (sync-oc-dragon.js, cada 1 min) la crea. Si Dragon la rechazó («error»), vuelve a la
--   cola cuando se le cambian los datos de Dragon; si no, se reintenta con el botón.
-- - oc_mandar_dragon ya no pide la autorización (Compras o quien la cargó).
-- - Si después no la autorizan, queda en Dragon y hay que anularla allá.
-- Idempotente. Ejecutar:
--   node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/ordenes_compra_dragon_al_guardar.sql

create or replace function private.oc_dragon_al_guardar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  reintento boolean := false;
begin
  if not new.dragon or new.importada or new.cancelada_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.dragon_estado = 'error' and old.dragon_estado = 'error' then
    reintento := (new.dragon_items, new.dragon_proveedor, new.dragon_motivo, new.dragon_condicion, new.dragon_lista, new.dragon_base, new.dragon_descuento)
      is distinct from (old.dragon_items, old.dragon_proveedor, old.dragon_motivo, old.dragon_condicion, old.dragon_lista, old.dragon_base, old.dragon_descuento);
  end if;
  if (new.dragon_estado is null or reintento) and private.oc_falta_dragon(new) is null then
    new.dragon_estado := 'pendiente';
    new.dragon_error := null;
    new.dragon_por := coalesce(private.oc_mi_nombre(), new.creada_por_nombre, 'al cargarla');
    if tg_op = 'UPDATE' then
      insert into public.ordenes_compra_eventos (numero, por, texto)
      values (new.numero, 'sistema', format('mandó la OC a Dragon al guardarla (DRAGONFISH_%s)', new.dragon_base));
    end if;
  end if;
  return new;
end $$;

create or replace function private.oc_dragon_al_guardar_evento() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.dragon_estado = 'pendiente' then
    insert into public.ordenes_compra_eventos (numero, por, texto)
    values (new.numero, 'sistema', format('mandó la OC a Dragon al cargarla (DRAGONFISH_%s)', new.dragon_base));
  end if;
  return null;
end $$;

drop trigger if exists ordenes_compra_dragon_al_guardar on public.ordenes_compra;
create trigger ordenes_compra_dragon_al_guardar
  before insert or update on public.ordenes_compra
  for each row execute function private.oc_dragon_al_guardar();

-- El evento de la OC nueva va después del insert (la FK de eventos necesita la fila)
drop trigger if exists ordenes_compra_dragon_al_guardar_ev on public.ordenes_compra;
create trigger ordenes_compra_dragon_al_guardar_ev
  after insert on public.ordenes_compra
  for each row execute function private.oc_dragon_al_guardar_evento();

-- Crear / reintentar a mano: Compras o quien la cargó, sin esperar la autorización
create or replace function public.oc_mandar_dragon(p_numero int) returns void
language plpgsql security definer set search_path = public as $$
declare o public.ordenes_compra; falta text;
begin
  select * into o from public.ordenes_compra where numero = p_numero for update;
  if o.numero is null then raise exception 'No existe la OC %', p_numero; end if;
  if not (private.tengo_permiso('ordenes_compra.compras') or o.creada_por = auth.uid()) then
    raise exception 'Solo Compras o quien cargó la OC puede crearla en Dragon' using errcode = '42501';
  end if;
  if not o.dragon then raise exception 'La OC no tiene tildado «Esta OC va a Dragon»'; end if;
  if o.dragon_estado in ('pendiente', 'enviando', 'ok') then raise exception 'La OC ya se mandó a Dragon'; end if;
  if o.cancelada_at is not null then raise exception 'La OC está cancelada'; end if;
  falta := private.oc_falta_dragon(o);
  if falta is not null then raise exception '%', falta; end if;
  update public.ordenes_compra set dragon_estado = 'pendiente', dragon_error = null, dragon_por = private.oc_mi_nombre(), actualizada_at = now()
   where numero = p_numero;
  perform private.oc_evento(p_numero, format('mandó la OC a Dragon (DRAGONFISH_%s)', o.dragon_base));
end $$;

grant execute on function public.oc_mandar_dragon(int) to authenticated;
