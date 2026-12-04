-- Órdenes de compras: maestro de proveedores de Flexxus (tabla PROVEEDORES de la base Firebird,
-- leída por el servidor vinculado FLEXXUS del SQL de la PC del puente). Es la lista del campo
-- «Razón social» del alta: trae CUIT, teléfono, mail, dirección, localidad y condición de IVA.
-- Con el tilde «Esta OC va a Dragon» el CUIT se cruza con el maestro de Dragon
-- (ordenes_compra_proveedores) y si no coincide se pide elegir el proveedor de Dragon.
-- Lo llena puente-sql/scripts/sync-pedidos-compra.js cada 1 hora. Solo lectura en Flexxus.
-- Idempotente. Ejecutar:
--   node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/ordenes_compra_proveedores_flexxus.sql

create table if not exists public.ordenes_compra_proveedores_flexxus (
  codigo text primary key,
  razon_social text not null,
  fantasia text,
  cuit text,
  telefono text,
  mail text,
  contacto text,
  direccion text,
  localidad text,
  condicion_iva text,
  activo boolean not null default true,
  ultima_compra date,
  actualizado_at timestamptz not null default now()
);
create index if not exists oc_prov_flexxus_cuit_idx on public.ordenes_compra_proveedores_flexxus (cuit);
alter table public.ordenes_compra_proveedores_flexxus enable row level security;

drop policy if exists oc_prov_flexxus_ver on public.ordenes_compra_proveedores_flexxus;
create policy oc_prov_flexxus_ver on public.ordenes_compra_proveedores_flexxus for select to authenticated
  using ((select private.tengo_permiso('ordenes_compra.view')));
revoke all on public.ordenes_compra_proveedores_flexxus from anon;
revoke insert, update, delete on public.ordenes_compra_proveedores_flexxus from authenticated;
grant select on public.ordenes_compra_proveedores_flexxus to authenticated;

-- Reemplaza el catálogo completo (los que ya no están en Flexxus se borran del hub, nunca en Flexxus).
create or replace function public.ordenes_compra_proveedores_flexxus_sync(p_token text, p_filas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'Clave de sincronización inválida' using errcode = '28000';
  end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) < 100 or jsonb_array_length(p_filas) > 30000 then
    raise exception 'Catálogo inválido' using errcode = '22023';
  end if;
  create temp table t_provf on commit drop as
    select distinct on (trim(f->>'codigo'))
           trim(f->>'codigo') codigo, trim(f->>'razon_social') razon_social,
           nullif(trim(f->>'fantasia'), '') fantasia, nullif(trim(f->>'cuit'), '') cuit,
           nullif(trim(f->>'telefono'), '') telefono, nullif(trim(f->>'mail'), '') mail,
           nullif(trim(f->>'contacto'), '') contacto, nullif(trim(f->>'direccion'), '') direccion,
           nullif(trim(f->>'localidad'), '') localidad, nullif(trim(f->>'condicion_iva'), '') condicion_iva,
           coalesce((f->>'activo')::boolean, true) activo,
           nullif(f->>'ultima_compra', '')::date ultima_compra
      from jsonb_array_elements(p_filas) f
     where coalesce(trim(f->>'codigo'), '') <> '' and coalesce(trim(f->>'razon_social'), '') <> '';
  insert into public.ordenes_compra_proveedores_flexxus as p
         (codigo, razon_social, fantasia, cuit, telefono, mail, contacto, direccion, localidad, condicion_iva, activo, ultima_compra, actualizado_at)
  select codigo, razon_social, fantasia, cuit, telefono, mail, contacto, direccion, localidad, condicion_iva, activo, ultima_compra, now()
    from t_provf
  on conflict (codigo) do update
    set razon_social = excluded.razon_social, fantasia = excluded.fantasia, cuit = excluded.cuit,
        telefono = excluded.telefono, mail = excluded.mail, contacto = excluded.contacto,
        direccion = excluded.direccion, localidad = excluded.localidad, condicion_iva = excluded.condicion_iva,
        activo = excluded.activo, ultima_compra = excluded.ultima_compra, actualizado_at = now()
    where (p.razon_social, p.fantasia, p.cuit, p.telefono, p.mail, p.contacto, p.direccion, p.localidad, p.condicion_iva, p.activo, p.ultima_compra)
          is distinct from (excluded.razon_social, excluded.fantasia, excluded.cuit, excluded.telefono, excluded.mail, excluded.contacto,
                            excluded.direccion, excluded.localidad, excluded.condicion_iva, excluded.activo, excluded.ultima_compra);
  get diagnostics v_n = row_count;
  delete from public.ordenes_compra_proveedores_flexxus p where not exists (select 1 from t_provf t where t.codigo = p.codigo);
  return v_n;
end $$;
revoke all on function public.ordenes_compra_proveedores_flexxus_sync(text, jsonb) from public;
grant execute on function public.ordenes_compra_proveedores_flexxus_sync(text, jsonb) to anon, authenticated;
