-- =====================================================================
-- Órdenes de compras · Autorización de compra + responsable por legajo (03/12/2026)
--
-- 1) Responsable por legajo: el formulario busca en `empleados` (no dados de baja) con
--    oc_empleados(q) y guarda el nombre en `responsable` y el número en `responsable_legajo`.
--    `empleados` tiene RLS de RR. HH.: la RPC devuelve solo legajo + nombre.
--
-- 2) OC de área Compras: antes de la autorización financiera va la «Autorización de compra»
--    (paso `acomp`). «Pedir autorización» se la pide primero a los autorizadores de compra
--    (ordenes_compra_config.autorizadores_compra: arranca con Facundo Roca); cuando la da,
--    la financiera se pide sola (al instante por Telegram; desde el link o el hub, en ≤ 5 min
--    con el cron de los diarios). Las OC de Compras que ya estaban autorizadas sin este paso
--    no lo piden (private.oc_requiere_compra).
-- =====================================================================

alter table public.ordenes_compra add column if not exists responsable_legajo text;
alter table public.ordenes_compra add column if not exists compra_pedida_at timestamptz;
alter table public.ordenes_compra add column if not exists compra_pedida_a text[];
alter table public.ordenes_compra_config add column if not exists autorizadores_compra uuid[] not null default '{}';

-- Facundo (Facundo Roca, legajo 14) en la agenda de Envío informes y reportes
update public.ordenes_compra_config
   set autorizadores_compra = array['35fd8f0e-fadf-4f00-96e2-c0d9fcc8d1f5'::uuid]
 where id = 1 and cardinality(autorizadores_compra) = 0;

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('ordenes_compra.autorizar_compra', 'ordenes_compra', 'approve', 'Órdenes de compras: autorización de compra desde el hub (OC de Compras)', 967)
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------
create or replace function private.oc_requiere_compra(o public.ordenes_compra)
returns boolean language sql immutable as $$
  select coalesce(o.area, '') = 'Compras' and not coalesce(o.importada, false)
     and (not (o.pasos ? 'autor') or o.pasos ? 'acomp')
$$;

-- ---------------------------------------------------------------------
-- Buscador de responsable: legajo exacto primero, después cada palabra en el nombre
create or replace function public.oc_empleados(p_q text)
returns table (legajo text, nombre text)
language plpgsql stable security definer set search_path = public as $$
declare
  t text := trim(coalesce(p_q, ''));
begin
  if not private.tengo_permiso('ordenes_compra.view') then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if t = '' then return; end if;
  return query
    select e.legajo, e.nombre from public.empleados e
     where e.activo and coalesce(e.estado_legajo, '') not ilike 'BAJA%' and e.legajo is not null
       and (e.legajo = t or e.legajo like t || '%'
            or (select bool_and(e.nombre ilike '%' || w || '%') from unnest(regexp_split_to_array(t, '\s+')) w))
     order by (e.legajo = t) desc, (e.legajo like t || '%') desc, e.nombre
     limit 20;
end $$;
revoke all on function public.oc_empleados(text) from public, anon;
grant execute on function public.oc_empleados(text) to authenticated;

-- Legajo del usuario que está cargando (para el responsable por defecto)
create or replace function public.oc_mi_legajo()
returns table (legajo text, nombre text)
language sql stable security definer set search_path = public as $$
  select e.legajo, e.nombre from public.usuarios u join public.empleados e on e.legajo = u.legajo
   where u.id = auth.uid() and private.tengo_permiso('ordenes_compra.view') limit 1
$$;
revoke all on function public.oc_mi_legajo() from public, anon;
grant execute on function public.oc_mi_legajo() to authenticated;

-- ---------------------------------------------------------------------
-- Encola los envíos de la financiera (la usan el pedido a mano y el automático)
create or replace function private.oc_encolar_financiera(p_numero int, p_por text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  d jsonb;
  envios jsonb;
begin
  select * into o from public.ordenes_compra where numero = p_numero;
  d := private.oc_destinatarios(p_numero);
  if jsonb_array_length(d -> 'contactos') = 0 then
    raise exception 'No hay autorizadores: el admin los elige en «Autorizadores» (de los contactos de Envío informes y reportes)';
  end if;
  with ins as (
    insert into public.ordenes_compra_whatsapp (numero, contacto_id, nombre, telefono, motivo)
    select p_numero, (x ->> 'id')::uuid, x ->> 'nombre', x ->> 'telefono', 'pedido'
      from jsonb_array_elements(d -> 'contactos') x
    returning id, nombre, telefono
  )
  select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'telefono', telefono)) into envios from ins;
  update public.ordenes_compra
     set pedida_at = now(), pedida_por = p_por,
         pedida_a = (select array_agg(x ->> 'nombre') from jsonb_array_elements(d -> 'contactos') x),
         ampliada_at = null, actualizada_at = now()
   where numero = p_numero;
  insert into public.ordenes_compra_eventos (numero, por, texto)
  values (p_numero, p_por, format('pidió la autorización financiera por Telegram a %s',
    (select string_agg(x ->> 'nombre', ', ') from jsonb_array_elements(d -> 'contactos') x)));
  return jsonb_build_object('envios', envios, 'oc', jsonb_build_object(
    'numero', o.numero, 'tipo', o.tipo, 'proveedor', o.proveedor, 'monto', o.monto_bruto, 'etapa', 'financiera',
    'observacion', o.observacion, 'cargo', coalesce(o.creada_por_nombre, o.responsable)));
end $$;

create or replace function public.oc_pedir_autorizacion(p_numero integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  cfg public.ordenes_compra_config;
  contactos jsonb;
  envios jsonb;
begin
  select * into o from public.ordenes_compra where numero = p_numero for update;
  if o.numero is null then raise exception 'No existe la OC %', p_numero; end if;
  if not (private.tengo_permiso('ordenes_compra.compras') or (o.creada_por = auth.uid() and private.tengo_permiso('ordenes_compra.view'))) then
    raise exception 'Solo Compras o quien cargó la OC pueden pedir la autorización' using errcode = '42501';
  end if;
  if o.pasos ? 'autor' then raise exception 'La OC ya está autorizada'; end if;
  if o.cancelada_at is not null then raise exception 'La OC está cancelada'; end if;

  -- OC de Compras sin autorización de compra: primero esa
  if private.oc_requiere_compra(o) and not (o.pasos ? 'acomp') then
    select * into cfg from public.ordenes_compra_config where id = 1;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'telefono', c.telefono) order by c.nombre), '[]')
      into contactos from public.informes_contactos c where c.id = any (cfg.autorizadores_compra) and c.activo;
    if jsonb_array_length(contactos) = 0 then
      raise exception 'No hay quién dé la autorización de compra: el admin lo elige en «Autorizadores»';
    end if;
    with ins as (
      insert into public.ordenes_compra_whatsapp (numero, contacto_id, nombre, telefono, motivo)
      select p_numero, (x ->> 'id')::uuid, x ->> 'nombre', x ->> 'telefono', 'compra'
        from jsonb_array_elements(contactos) x
      returning id, nombre, telefono
    )
    select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'telefono', telefono)) into envios from ins;
    update public.ordenes_compra
       set compra_pedida_at = now(), pedida_por = private.oc_mi_nombre(),
           compra_pedida_a = (select array_agg(x ->> 'nombre') from jsonb_array_elements(contactos) x),
           actualizada_at = now()
     where numero = p_numero;
    perform private.oc_evento(p_numero, format('pidió la autorización de compra por Telegram a %s',
      (select string_agg(x ->> 'nombre', ', ') from jsonb_array_elements(contactos) x)));
    return jsonb_build_object('envios', envios, 'oc', jsonb_build_object(
      'numero', o.numero, 'tipo', o.tipo, 'proveedor', o.proveedor, 'monto', o.monto_bruto, 'etapa', 'compra',
      'observacion', o.observacion, 'cargo', coalesce(o.creada_por_nombre, o.responsable)));
  end if;

  return private.oc_encolar_financiera(p_numero, private.oc_mi_nombre());
end $$;

-- Solo servidor: OC con la autorización de compra dada y la financiera sin pedir → la pide
-- (p_numero = una sola, la del botón de Telegram; null = todas, el cron de los diarios)
create or replace function public.oc_financiera_pendiente(p_numero integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  out jsonb := '[]';
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Solo servidor' using errcode = '42501'; end if;
  for r in
    select o.numero, o.pasos -> 'acomp' ->> 'por' as por from public.ordenes_compra o
     where (p_numero is null or o.numero = p_numero)
       and o.pasos ? 'acomp' and not (o.pasos ? 'autor') and o.pedida_at is null and o.cancelada_at is null
     for update skip locked
  loop
    begin
      out := out || jsonb_build_array(private.oc_encolar_financiera(r.numero, 'sistema'));
    exception when others then
      insert into public.ordenes_compra_eventos (numero, por, texto)
      values (r.numero, 'sistema', 'no se pudo pedir la autorización financiera sola: ' || sqlerrm);
      update public.ordenes_compra set pedida_at = now(), pedida_por = 'sistema (sin autorizadores)' where numero = r.numero;
    end;
  end loop;
  return out;
end $$;
revoke all on function public.oc_financiera_pendiente(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Respuestas: el envío con motivo «compra» tilda `acomp`; los demás, `autor`
create or replace function private.oc_link_datos(e ordenes_compra_whatsapp)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'nombre', e.nombre,
    'etapa', case when e.motivo = 'compra' then 'compra' else 'financiera' end,
    'numero', o.numero, 'tipo', o.tipo, 'proveedor', o.proveedor, 'monto', o.monto_bruto,
    'observacion', o.observacion, 'cargo', coalesce(o.creada_por_nombre, o.responsable), 'area', o.area,
    'responsable', o.responsable,
    'forma_pago', o.forma_pago, 'plazo', o.plazo, 'fecha_entrega', o.fecha_entrega, 'archivo_url', o.archivo_url,
    'items', case when o.dragon then o.dragon_items else '[]'::jsonb end,
    'autorizada_por', o.pasos -> (case when e.motivo = 'compra' then 'acomp' else 'autor' end) ->> 'por',
    'autorizada_at', o.pasos -> (case when e.motivo = 'compra' then 'acomp' else 'autor' end) ->> 'at',
    'cancelada_por', o.cancelada_por,
    'cancelada_at', o.cancelada_at,
    'no_autorizada', coalesce(o.no_autorizada, false))
  from public.ordenes_compra o where o.numero = e.numero;
$$;

create or replace function private.oc_responder(e public.ordenes_compra_whatsapp, p_autoriza boolean, p_via text, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  paso text := case when e.motivo = 'compra' then 'acomp' else 'autor' end;
  que text := case when e.motivo = 'compra' then 'la autorización de compra' else 'la OC' end;
  desde text := case when p_via = 'telegram' then 'Telegram' else 'el link' end;
begin
  select * into o from public.ordenes_compra where numero = e.numero for update;
  if o.pasos ? paso or o.cancelada_at is not null then return; end if;
  if paso = 'autor' and private.oc_requiere_compra(o) and not (o.pasos ? 'acomp') then return; end if;
  update public.ordenes_compra_whatsapp set respuesta = case when p_autoriza then 'SI' else 'NO' end, respondio_at = now() where id = e.id;
  if p_autoriza then
    update public.ordenes_compra
       set pasos = pasos || jsonb_build_object(paso, jsonb_build_object('por', e.nombre, 'at', now(), 'via', p_via)),
           actualizada_at = now()
     where numero = o.numero;
    insert into public.ordenes_compra_eventos (numero, por, texto)
    values (o.numero, e.nombre, case when paso = 'acomp' then 'dio la autorización de compra desde ' else 'autorizó la OC desde ' end || desde);
  else
    update public.ordenes_compra
       set cancelada_at = now(), cancelada_por = e.nombre, no_autorizada = true, actualizada_at = now(),
           cancelada_motivo = coalesce('No autorizada: ' || p_motivo,
             format('No autorizada%s (%s)', case when paso = 'acomp' then ' en la autorización de compra' else '' end, desde))
     where numero = o.numero;
    insert into public.ordenes_compra_eventos (numero, por, texto)
    values (o.numero, e.nombre, format('NO dio %s desde %s', que, desde) || coalesce(': ' || p_motivo, ''));
  end if;
end $$;

create or replace function public.oc_telegram_responder(p_envio bigint, p_autoriza boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.ordenes_compra_whatsapp;
begin
  select * into e from public.ordenes_compra_whatsapp where id = p_envio;
  if e.id is null then return jsonb_build_object('error', 'envio'); end if;
  perform private.oc_responder(e, p_autoriza, 'telegram', null);
  return jsonb_build_object('oc', private.oc_link_datos(e));
end $$;

create or replace function public.oc_link_responder(p_token text, p_clave text, p_autoriza boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
begin
  select * into t from private.oc_link_control(p_token, p_clave);
  if t.error is not null then return jsonb_build_object('error', t.error, 'restantes', t.restantes); end if;
  perform private.oc_responder(t.envio, p_autoriza, 'whatsapp', nullif(left(trim(coalesce(p_motivo, '')), 300), ''));
  return jsonb_build_object('oc', private.oc_link_datos(t.envio));
end $$;

-- ---------------------------------------------------------------------
create or replace function public.oc_paso(p_numero integer, p_paso text, p_hecho boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  permiso text := case p_paso
    when 'valid' then 'ordenes_compra.compras' when 'acep' then 'ordenes_compra.compras'
    when 'env' then 'ordenes_compra.flexxus'  -- «Enviada al proveedor» es de Administración (03/12/2026)
    when 'acomp' then 'ordenes_compra.autorizar_compra'
    when 'autor' then 'ordenes_compra.autorizar'
    when 'f_oc' then 'ordenes_compra.flexxus' when 'f_rem' then 'ordenes_compra.flexxus' when 'f_fac' then 'ordenes_compra.flexxus' end;
  nombres jsonb := '{"valid":"Validación Dto. Compras","acomp":"Autorización de compra","autor":"Autorización financiera","env":"Enviada al proveedor","acep":"Aceptada por el proveedor","f_oc":"OC cargada en Flexxus","f_rem":"Remito cargado en Flexxus","f_fac":"Factura cargada en Flexxus"}';
begin
  if permiso is null then raise exception 'Paso inválido'; end if;
  if not (private.tengo_permiso(permiso)
          or (p_paso in ('valid', 'env', 'acep') and private.tengo_permiso('ordenes_compra.tildar'))) then
    raise exception 'No tenés permiso para este paso' using errcode = '42501';
  end if;
  select * into o from public.ordenes_compra where numero = p_numero for update;
  if o.numero is null then raise exception 'No existe la OC %', p_numero; end if;
  if o.cancelada_at is not null and p_hecho then raise exception 'La OC está cancelada'; end if;
  if p_hecho and p_paso = 'acomp' and not private.oc_requiere_compra(o) then
    raise exception 'La autorización de compra es solo para las OC del área Compras';
  end if;
  if p_hecho and p_paso = 'autor' and private.oc_requiere_compra(o) and not (o.pasos ? 'acomp') then
    raise exception 'Primero tiene que estar la autorización de compra';
  end if;
  if p_hecho then
    update public.ordenes_compra
       set pasos = pasos || jsonb_build_object(p_paso, jsonb_build_object('por', private.oc_mi_nombre(), 'uid', auth.uid(), 'at', now(), 'via', 'hub')),
           actualizada_at = now()
     where numero = p_numero;
    perform private.oc_evento(p_numero, format('tildó «%s»', nombres ->> p_paso));
  else
    update public.ordenes_compra set pasos = pasos - p_paso, actualizada_at = now() where numero = p_numero;
    perform private.oc_evento(p_numero, format('destildó «%s»', nombres ->> p_paso));
  end if;
  return (select pasos from public.ordenes_compra where numero = p_numero);
end $$;

-- A quién le llegaría (detalle de la OC): en la etapa de compra, a los de compra
create or replace function public.oc_sugerido(p_numero integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d jsonb; o public.ordenes_compra; cfg public.ordenes_compra_config;
begin
  select * into o from public.ordenes_compra where numero = p_numero;
  if o.numero is null or not private.oc_puedo_ver(o.area, o.creada_por) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  d := private.oc_destinatarios(p_numero);
  select * into cfg from public.ordenes_compra_config where id = 1;
  return jsonb_build_object(
    'nombres', (select coalesce(jsonb_agg(x ->> 'nombre'), '[]') from jsonb_array_elements(d -> 'contactos') x),
    'resto',   (select coalesce(jsonb_agg(x ->> 'nombre'), '[]') from jsonb_array_elements(d -> 'resto') x),
    'compra',  (select coalesce(jsonb_agg(c.nombre order by c.nombre), '[]') from public.informes_contactos c
                 where c.id = any (cfg.autorizadores_compra) and c.activo),
    'motivo', d -> 'motivo', 'horas', d -> 'horas');
end $$;

-- Autorizadores de compra (solo admin del módulo)
create or replace function public.oc_autorizadores_compra_guardar(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.oc_soy_admin()) then raise exception 'Solo el admin' using errcode = '42501'; end if;
  update public.ordenes_compra_config set autorizadores_compra = coalesce(p_ids, '{}'), actualizada_at = now() where id = 1;
end $$;
revoke all on function public.oc_autorizadores_compra_guardar(uuid[]) from public, anon;
grant execute on function public.oc_autorizadores_compra_guardar(uuid[]) to authenticated;

-- oc_guardar: guarda también el legajo del responsable
CREATE OR REPLACE FUNCTION public.oc_guardar(p jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_num int := nullif(p ->> 'numero', '')::int;
  o public.ordenes_compra;
  es_compras boolean := private.tengo_permiso('ordenes_compra.compras');
  v_items jsonb := coalesce(p -> 'dragon_items', '[]'::jsonb);
  v_dragon boolean := coalesce((p ->> 'dragon')::boolean, false);
  v_monto numeric := nullif(p ->> 'monto_bruto', '')::numeric;
  v_sub int := nullif(p ->> 'subtipo_id', '')::int;
  v_desc numeric := least(greatest(coalesce(nullif(p ->> 'dragon_descuento', '')::numeric, 0), 0), 100);
  s public.ordenes_compra_subtipos;
begin
  if not private.tengo_permiso('ordenes_compra.view') then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if coalesce(p ->> 'tipo', '') not in ('Producto', 'Gastos', 'Servicios', 'Talleres') then raise exception 'Elegí el tipo de compra'; end if;
  if coalesce(trim(p ->> 'proveedor'), '') = '' then raise exception 'Falta el proveedor'; end if;
  -- Subtipo (árbol de autorizadores): tiene que ser del mismo tipo; obligatorio si el tipo tiene subtipos activos
  if v_sub is not null then
    select * into s from public.ordenes_compra_subtipos where id = v_sub;
    if s.id is null or s.tipo <> p ->> 'tipo' then raise exception 'El subtipo no corresponde al tipo de compra'; end if;
    if not s.activo and not exists (select 1 from public.ordenes_compra where numero = v_num and subtipo_id = v_sub) then
      raise exception 'Ese subtipo ya no existe: elegí otro';
    end if;
  elsif exists (select 1 from public.ordenes_compra_subtipos where tipo = p ->> 'tipo' and activo) then
    raise exception 'Elegí el subtipo';
  end if;
  -- Con Dragon, el monto bruto es el total de los artículos con IVA (21 %), descontando el % de cada
  -- renglón ("descuento") y el % general de la OC (dragon_descuento), como lo calcula Dragon
  if v_dragon and jsonb_array_length(v_items) > 0 then
    select round(sum(coalesce((i ->> 'cantidad')::numeric, 0) * coalesce((i ->> 'precio')::numeric, 0)
                     * (1 - least(greatest(coalesce((i ->> 'descuento')::numeric, 0), 0), 100) / 100))
                 * (1 - v_desc / 100) * 1.21, 2)
      into v_monto from jsonb_array_elements(v_items) i;
  end if;

  if v_num is null then
    perform pg_advisory_xact_lock(hashtext('ordenes_compra_numero'));
    select greatest(coalesce(max(numero), 0) + 1, 15550) into v_num from public.ordenes_compra;
    insert into public.ordenes_compra (numero, creada_por, creada_por_nombre) values (v_num, auth.uid(), private.oc_mi_nombre());
    perform private.oc_evento(v_num, 'creó la OC');
  else
    select * into o from public.ordenes_compra where numero = v_num for update;
    if o.numero is null then raise exception 'No existe la OC %', v_num; end if;
    if not (es_compras or (o.creada_por = auth.uid() and not (o.pasos ? 'autor'))) then
      raise exception 'Solo Compras puede editar esta OC (o quien la cargó, antes de que se autorice)' using errcode = '42501';
    end if;
    if o.dragon_estado in ('enviando', 'ok') and v_dragon and o.dragon_items is distinct from v_items then
      raise exception 'La OC ya se mandó a Dragon: los artículos no se pueden cambiar desde acá';
    end if;
    perform private.oc_evento(v_num, 'editó la OC');
  end if;

  update public.ordenes_compra set
    tipo = p ->> 'tipo',
    subtipo_id = v_sub,
    planificable = coalesce((p ->> 'planificable')::boolean, true),
    metodo = coalesce(nullif(p ->> 'metodo', ''), 'Sin anticipo'),
    area = nullif(p ->> 'area', ''),
    responsable = nullif(trim(p ->> 'responsable'), ''),
    responsable_legajo = nullif(trim(p ->> 'responsable_legajo'), ''),
    proveedor = trim(p ->> 'proveedor'),
    proveedor_cuit = nullif(trim(p ->> 'proveedor_cuit'), ''),
    contacto = nullif(trim(p ->> 'contacto'), ''),
    telefono = nullif(trim(p ->> 'telefono'), ''),
    mail = nullif(trim(p ->> 'mail'), ''),
    observacion = nullif(trim(p ->> 'observacion'), ''),
    fecha_compra = nullif(p ->> 'fecha_compra', '')::date,
    fecha_entrega = nullif(p ->> 'fecha_entrega', '')::date,
    forma_pago = nullif(p ->> 'forma_pago', ''),
    plazo = nullif(p ->> 'plazo', ''),
    monto_bruto = v_monto,
    archivo_url = nullif(trim(p ->> 'archivo_url'), ''),
    archivo_path = coalesce(nullif(p ->> 'archivo_path', ''), archivo_path),
    dragon = v_dragon,
    dragon_base = coalesce(nullif(p ->> 'dragon_base', ''), 'INDOD'),
    dragon_proveedor = nullif(p ->> 'dragon_proveedor', ''),
    dragon_proveedor_nombre = nullif(p ->> 'dragon_proveedor_nombre', ''),
    dragon_motivo = nullif(p ->> 'dragon_motivo', ''),
    dragon_condicion = nullif(p ->> 'dragon_condicion', ''),
    dragon_lista = coalesce(nullif(p ->> 'dragon_lista', ''), 'LISTA0'),
    dragon_items = case when dragon_estado in ('enviando', 'ok') then dragon_items else v_items end,
    dragon_descuento = case when dragon_estado in ('enviando', 'ok') then dragon_descuento else v_desc end,
    actualizada_at = now()
  where numero = v_num;
  return v_num;
end $function$;


-- Los envíos de la autorización de compra van con motivo «compra»
alter table public.ordenes_compra_whatsapp drop constraint if exists ordenes_compra_whatsapp_motivo_check;
alter table public.ordenes_compra_whatsapp add constraint ordenes_compra_whatsapp_motivo_check check (motivo in ('pedido', 'ampliado', 'compra'));

-- «Enviada al proveedor» pasa a Administración (permiso ordenes_compra.flexxus)
update public.permisos set label = 'Órdenes de compras: enviada al proveedor y OC, remito y factura en Flexxus' where clave = 'ordenes_compra.flexxus';
update public.permisos set label = 'Órdenes de compras: validar, aceptada, cancelar y crear en Dragon' where clave = 'ordenes_compra.compras';
