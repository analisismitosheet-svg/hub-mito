-- Órdenes de compras · Solicitud de alta de proveedor en Flexxus (10/12/2026).
-- Desde la pantalla de OC cualquiera con ordenes_compra.view pide el alta de un proveedor que no
-- está en Flexxus. Obligatorio: razón social, CUIT, constancia de CUIT/CUIL en PDF, teléfono, mail,
-- alias para pagar, forma y plazo de pago. Opcional: banco, CBU/CVU, titular, contacto, observación.
-- Administración (ordenes_compra.flexxus) lo carga a mano en Flexxus (el hub solo lee Flexxus) y
-- la marca «Dada de alta» con el código, o la rechaza con motivo. La lista avisa si el CUIT ya
-- apareció en el maestro de Flexxus (ordenes_compra_proveedores_flexxus, sync de cada 1 hora).
-- Idempotente. Ejecutar:
--   node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/ordenes_compra_altas_proveedor.sql

create table if not exists public.ordenes_compra_altas_proveedor (
  id bigint generated always as identity primary key,
  razon_social text not null,
  cuit text not null,
  contacto text,
  telefono text not null,
  mail text not null,
  alias text not null,
  banco text,
  cbu text,
  titular text,
  forma_pago text not null,
  plazo_pago text not null,
  constancia_path text not null,
  observacion text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'alta', 'rechazada')),
  flexxus_codigo text,
  motivo text,
  pedida_por uuid default auth.uid(),
  pedida_por_nombre text,
  pedida_at timestamptz not null default now(),
  resuelta_por_nombre text,
  resuelta_at timestamptz
);
create index if not exists oc_altas_prov_estado_idx on public.ordenes_compra_altas_proveedor (estado, pedida_at desc);
alter table public.ordenes_compra_altas_proveedor enable row level security;

-- Ve las propias quien tiene la pantalla; todas Administración (flexxus), Compras y admin.
drop policy if exists oc_altas_prov_ver on public.ordenes_compra_altas_proveedor;
create policy oc_altas_prov_ver on public.ordenes_compra_altas_proveedor for select to authenticated
  using ((select private.tengo_permiso('ordenes_compra.view')) and (
    pedida_por = (select auth.uid())
    or (select private.tengo_permiso('ordenes_compra.flexxus'))
    or (select private.tengo_permiso('ordenes_compra.compras'))));
revoke all on public.ordenes_compra_altas_proveedor from anon;
revoke insert, update, delete on public.ordenes_compra_altas_proveedor from authenticated;
grant select on public.ordenes_compra_altas_proveedor to authenticated;

-- Pedir el alta (valida lo obligatorio; el archivo ya tiene que estar subido en su carpeta).
create or replace function public.oc_alta_proveedor_pedir(p jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_cuit text := regexp_replace(coalesce(p->>'cuit', ''), '\D', '', 'g');
  v_cbu text := regexp_replace(coalesce(p->>'cbu', ''), '\D', '', 'g');
  v_path text := trim(coalesce(p->>'constancia_path', ''));
  v_id bigint;
begin
  if not private.tengo_permiso('ordenes_compra.view') then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if coalesce(trim(p->>'razon_social'), '') = '' then raise exception 'Falta la razón social'; end if;
  if length(v_cuit) <> 11 then raise exception 'El CUIT tiene que tener 11 números'; end if;
  if coalesce(trim(p->>'telefono'), '') = '' then raise exception 'Falta el teléfono'; end if;
  if coalesce(trim(p->>'mail'), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'El mail no es válido'; end if;
  if coalesce(trim(p->>'alias'), '') = '' then raise exception 'Falta el alias para pagar'; end if;
  if v_cbu <> '' and length(v_cbu) <> 22 then raise exception 'El CBU/CVU tiene que tener 22 números'; end if;
  if coalesce(trim(p->>'forma_pago'), '') = '' then raise exception 'Falta la forma de pago'; end if;
  if coalesce(trim(p->>'plazo_pago'), '') = '' then raise exception 'Falta el plazo de pago'; end if;
  if v_path = '' or split_part(v_path, '/', 1) <> auth.uid()::text then raise exception 'Falta la constancia de CUIT en PDF'; end if;
  if exists (select 1 from public.ordenes_compra_altas_proveedor where cuit = v_cuit and estado = 'pendiente') then
    raise exception 'Ya hay una solicitud pendiente para ese CUIT';
  end if;
  insert into public.ordenes_compra_altas_proveedor
         (razon_social, cuit, contacto, telefono, mail, alias, banco, cbu, titular, forma_pago, plazo_pago, constancia_path, observacion, pedida_por, pedida_por_nombre)
  values (upper(trim(p->>'razon_social')), v_cuit, nullif(trim(p->>'contacto'), ''), trim(p->>'telefono'), lower(trim(p->>'mail')),
          trim(p->>'alias'), nullif(trim(p->>'banco'), ''), nullif(v_cbu, ''), nullif(trim(p->>'titular'), ''),
          trim(p->>'forma_pago'), trim(p->>'plazo_pago'), v_path, nullif(trim(p->>'observacion'), ''),
          auth.uid(), coalesce(private.oc_mi_nombre(), 'usuario'))
  returning id into v_id;
  return v_id;
end $$;

-- Resolver (Administración): 'alta' con código de Flexxus, 'rechazada' con motivo o 'pendiente' para reabrir.
create or replace function public.oc_alta_proveedor_resolver(p_id bigint, p_estado text, p_codigo text default null, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.tengo_permiso('ordenes_compra.flexxus') then
    raise exception 'Solo Administración marca las altas en Flexxus' using errcode = '42501';
  end if;
  if p_estado not in ('alta', 'rechazada', 'pendiente') then raise exception 'Estado inválido'; end if;
  if p_estado = 'rechazada' and coalesce(trim(p_motivo), '') = '' then raise exception 'Escribí el motivo del rechazo'; end if;
  update public.ordenes_compra_altas_proveedor
     set estado = p_estado,
         flexxus_codigo = case when p_estado = 'alta' then nullif(trim(p_codigo), '') end,
         motivo = case when p_estado = 'rechazada' then trim(p_motivo) end,
         resuelta_por_nombre = case when p_estado = 'pendiente' then null else coalesce(private.oc_mi_nombre(), 'usuario') end,
         resuelta_at = case when p_estado = 'pendiente' then null else now() end
   where id = p_id;
  if not found then raise exception 'No existe la solicitud'; end if;
end $$;

-- ¿Qué CUIT de las solicitudes ya están en el maestro de Flexxus? (CUIT sin guiones → código)
create or replace function public.oc_altas_en_flexxus(p_cuits text[])
returns table(cuit text, codigo text, razon_social text) language sql stable security definer set search_path = public as $$
  select distinct on (d) d, f.codigo, f.razon_social
    from public.ordenes_compra_proveedores_flexxus f
    cross join lateral (select regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g') d) x
   where private.tengo_permiso('ordenes_compra.view') and d = any (p_cuits)
   order by d, f.activo desc, f.ultima_compra desc nulls last
$$;

revoke all on function public.oc_alta_proveedor_pedir(jsonb) from public, anon;
revoke all on function public.oc_alta_proveedor_resolver(bigint, text, text, text) from public, anon;
revoke all on function public.oc_altas_en_flexxus(text[]) from public, anon;
grant execute on function public.oc_alta_proveedor_pedir(jsonb) to authenticated;
grant execute on function public.oc_alta_proveedor_resolver(bigint, text, text, text) to authenticated;
grant execute on function public.oc_altas_en_flexxus(text[]) to authenticated;

-- ---------- Constancias (bucket privado, solo PDF, carpeta = uid de quien pide) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('oc-altas-proveedor', 'oc-altas-proveedor', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists oc_altas_prov_archivos_leer on storage.objects;
drop policy if exists oc_altas_prov_archivos_subir on storage.objects;
create policy oc_altas_prov_archivos_leer on storage.objects for select to authenticated
  using (bucket_id = 'oc-altas-proveedor' and (
    (private.tengo_permiso('ordenes_compra.view') and (storage.foldername(name))[1] = auth.uid()::text)
    or private.tengo_permiso('ordenes_compra.flexxus')
    or private.tengo_permiso('ordenes_compra.compras')));
create policy oc_altas_prov_archivos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'oc-altas-proveedor' and private.tengo_permiso('ordenes_compra.view')
              and (storage.foldername(name))[1] = auth.uid()::text);
