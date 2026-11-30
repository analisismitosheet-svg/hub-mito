-- =====================================================
-- Compras > Planificación de compras (30/11/2026): lead time, MOQ y ofertas por proveedor.
-- Dragon no los tiene: los carga Compras en la pantalla (solapa «Proveedores»). Lo que no está cargado
-- usa el valor por defecto de la pantalla y se marca como «supuesto».
-- proveedor = código de proveedor de Dragon (el de Stock valorizado: MOZH, TCOL, ID...).
-- Leer y editar: permiso analisis_ventas.view (rol compras) o admin.
-- =====================================================
create table if not exists public.compras_proveedor_param (
  proveedor text primary key,
  lead_time integer check (lead_time is null or lead_time between 1 and 365),     -- días desde la OC hasta que el local lo acepta
  moq integer check (moq is null or moq >= 0),                                     -- unidades mínimas por artículo
  multiplo integer check (multiplo is null or multiplo >= 1),                      -- múltiplo de caja / curva
  oferta text,                                                                     -- descuento por volumen, aumento anunciado, cierre de contenedor...
  oferta_hasta date,
  nota text,
  actualizado_por uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.compras_proveedor_param enable row level security;

drop policy if exists compras_proveedor_param_ver on public.compras_proveedor_param;
create policy compras_proveedor_param_ver on public.compras_proveedor_param for select to authenticated
  using (private.tengo_permiso('analisis_ventas.view'));

drop policy if exists compras_proveedor_param_alta on public.compras_proveedor_param;
create policy compras_proveedor_param_alta on public.compras_proveedor_param for insert to authenticated
  with check (private.tengo_permiso('analisis_ventas.view'));

drop policy if exists compras_proveedor_param_editar on public.compras_proveedor_param;
create policy compras_proveedor_param_editar on public.compras_proveedor_param for update to authenticated
  using (private.tengo_permiso('analisis_ventas.view'))
  with check (private.tengo_permiso('analisis_ventas.view'));

drop policy if exists compras_proveedor_param_borrar on public.compras_proveedor_param;
create policy compras_proveedor_param_borrar on public.compras_proveedor_param for delete to authenticated
  using (private.tengo_permiso('analisis_ventas.view'));

revoke all on public.compras_proveedor_param from anon;
grant select, insert, update, delete on public.compras_proveedor_param to authenticated;

-- quién y cuándo, siempre del servidor
create or replace function private.compras_proveedor_param_tocar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.actualizado_por := auth.uid();
  return new;
end
$$;
drop trigger if exists compras_proveedor_param_tocar on public.compras_proveedor_param;
create trigger compras_proveedor_param_tocar before insert or update on public.compras_proveedor_param
  for each row execute function private.compras_proveedor_param_tocar();
