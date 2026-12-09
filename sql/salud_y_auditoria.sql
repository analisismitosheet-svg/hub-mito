-- Salud del sistema y auditoría (09/12/2026).
--
-- 1) SALUD: cada proceso programado de la PC del puente manda un «latido» al terminar
--    (puente-sql/scripts/latido.js -> RPC registrar_latido, validada con el PUENTE_TOKEN como
--    publicar_urls_puente). Las salidas del puente y los agentes las revisa /api/informe?evento=salud
--    (pg_cron cada 5 min), que además compara cada proceso contra su frecuencia y avisa por
--    Telegram cuando algo se cae y cuando vuelve (solo en el cambio, sin repetir).
--    Pantalla: Sistemas → Salud del sistema (/sistemas/salud).
--
-- 2) AUDITORÍA: trigger genérico private.auditar() en las tablas que se cargan a mano.
--    Guarda quién, cuándo y qué cambió (solo los campos que cambiaron). Lo que escriben los
--    syncs con la service role (sin usuario) no se registra. Se guarda 1 año.

create extension if not exists pgcrypto with schema extensions;

-- Permisos (el admin los tiene siempre; se dan individuales o por rol desde Roles)
insert into public.permisos (clave, modulo, accion, label, orden) values
  ('sistemas.salud.view', 'sistemas', 'view', 'Ver (Salud del sistema)', 1000),
  ('sistemas.auditoria.view', 'sistemas', 'view', 'Ver auditoría (quién cambió qué)', 1000)
on conflict (clave) do nothing;

/* ------------------------------------------------------------------ */
/*  1. Salud                                                            */
/* ------------------------------------------------------------------ */

create table if not exists public.salud_procesos (
  proceso          text primary key,
  nombre           text not null,
  -- 'latido' = lo informa la PC al terminar cada corrida; 'externo' = lo prueba Vercel
  tipo             text not null default 'latido' check (tipo in ('latido', 'externo')),
  descripcion      text,
  -- Se avisa si pasan más de estos minutos sin una corrida OK
  max_sin_ok_min   integer not null default 60,
  -- Corridas con error seguidas para avisar (evita avisos por un error suelto)
  errores_para_aviso integer not null default 2,
  activo           boolean not null default true,
  orden            integer not null default 100,
  ultimo_fin       timestamptz,
  ultimo_ok_at     timestamptz,
  ok               boolean,
  detalle          text,
  duracion_ms      integer,
  errores_seguidos integer not null default 0,
  -- Estado que se avisó por última vez: null/'ok' = todo bien; 'falla' / 'atrasado' = se avisó la caída
  estado_avisado   text,
  avisado_at       timestamptz
);

alter table public.salud_procesos enable row level security;

drop policy if exists salud_procesos_ver on public.salud_procesos;
create policy salud_procesos_ver on public.salud_procesos
  for select to authenticated
  using ((select private.tiene_permiso('sistemas.salud.view')));

drop policy if exists salud_procesos_editar on public.salud_procesos;
create policy salud_procesos_editar on public.salud_procesos
  for update to authenticated
  using ((select private.es_admin()))
  with check ((select private.es_admin()));

-- Procesos conocidos (frecuencia real en puente-sql/scripts/instalar-tarea.ps1)
insert into public.salud_procesos (proceso, nombre, tipo, descripcion, max_sin_ok_min, errores_para_aviso, orden) values
  ('puente-principal',          'Puente SQL (Funnel)',          'externo', 'Vercel → Tailscale Funnel → puente en DESKTOP-OA4GU6I', 15, 3, 1),
  ('puente-respaldo',           'Puente SQL (respaldo)',        'externo', 'Vercel → túnel de Cloudflare → puente', 60, 3, 2),
  ('agentes-ia',                'Agentes IA',                   'externo', 'Vercel → Funnel → mito-server (:4000)', 30, 3, 3),
  ('sync-pedidos-venta',        'Sync pedidos de venta',        'latido',  'Cada 15 min (últimos 7 días)', 60, 3, 10),
  ('sync-pedidos-compra',       'Sync pedidos de compra',       'latido',  'Cada hora', 180, 2, 11),
  ('sync-tiendanube',           'Sync Tiendanube',              'latido',  'Cada 20 min', 90, 3, 12),
  ('tn-estados',                'Estados Tiendanube',           'latido',  'Cada 1 min', 20, 5, 13),
  ('sync-franquicias-dragon',   'Pedidos franquicias a Dragon', 'latido',  'Cada 1 min', 20, 5, 14),
  ('sync-arqueos',              'Arqueos de locales',           'latido',  'Cada 2 min (dentro de Pedidos franquicias)', 30, 5, 15),
  ('sync-articulos',            'Sync artículos',               'latido',  'Diario 07:15', 1560, 1, 20),
  ('sync-equivalencias',        'Sync equivalencias',           'latido',  'Diario 07:00', 1560, 1, 21),
  ('sync-fotos-tiendanube',     'Fotos Tiendanube',             'latido',  'Diario 07:40', 1560, 1, 22),
  ('remito-bolsas-web',         'Remito de bolsas web',         'latido',  'Diario 10:00', 1560, 1, 23),
  ('reposicion-franquicias-auto','Reposición franquicias',      'latido',  'Cada 1 min (arma la diaria a su hora)', 20, 5, 16),
  ('sync-oc-dragon',            'Órdenes de compra a Dragon',   'latido',  'Cada 1 min', 20, 5, 17),
  ('sync-ventas-locales',       'Venta diaria de locales',      'latido',  'Cada 1 min (corre de verdad una vez por hora)', 90, 5, 18)
on conflict (proceso) do update
  set nombre = excluded.nombre, tipo = excluded.tipo, descripcion = excluded.descripcion, orden = excluded.orden;

/** La PC del puente avisa que terminó una corrida. Solo con el PUENTE_TOKEN (hash en puente_secreto).
 *  Un proceso que no está en la lista se agrega solo (apagado para avisos hasta que se configure). */
create or replace function public.registrar_latido(
  p_token text, p_proceso text, p_ok boolean, p_detalle text default null, p_duracion_ms integer default null
) returns void
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_hash text;
begin
  select token_hash into v_hash from public.puente_secreto where id = 1;
  if v_hash is null or v_hash <> encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') then
    raise exception 'token invalido';
  end if;
  if p_proceso !~ '^[a-z0-9-]{2,60}$' then
    raise exception 'proceso invalido';
  end if;

  insert into public.salud_procesos (proceso, nombre, tipo, activo, ultimo_fin, ultimo_ok_at, ok, detalle, duracion_ms, errores_seguidos)
  values (p_proceso, p_proceso, 'latido', false, now(), case when p_ok then now() end, p_ok,
          left(p_detalle, 500), p_duracion_ms, case when p_ok then 0 else 1 end)
  on conflict (proceso) do update
    set ultimo_fin = now(),
        ultimo_ok_at = case when p_ok then now() else salud_procesos.ultimo_ok_at end,
        ok = p_ok,
        detalle = left(p_detalle, 500),
        duracion_ms = p_duracion_ms,
        errores_seguidos = case when p_ok then 0 else salud_procesos.errores_seguidos + 1 end;
end;
$function$;

revoke all on function public.registrar_latido(text, text, boolean, text, integer) from public;
grant execute on function public.registrar_latido(text, text, boolean, text, integer) to anon, authenticated;

-- Quién recibe los avisos por Telegram (solo admin: config_app la leen todos los aprobados)
create table if not exists public.salud_contactos (
  telefono  text primary key,
  nombre    text,
  creado_at timestamptz not null default now()
);
alter table public.salud_contactos enable row level security;
drop policy if exists salud_contactos_admin on public.salud_contactos;
create policy salud_contactos_admin on public.salud_contactos
  for all to authenticated
  using ((select private.es_admin()))
  with check ((select private.es_admin()));
-- (primera versión lo guardaba en config_app)
delete from public.config_app where clave = 'salud_avisos';

-- Revisión cada 5 min (Vercel prueba el puente y los agentes, mira los latidos y avisa)
select cron.unschedule('salud-sistema') where exists (select 1 from cron.job where jobname = 'salud-sistema');
select cron.schedule(
  'salud-sistema',
  '*/5 * * * *',
  $$select net.http_get('https://hub-mito.vercel.app/api/informe?evento=salud', timeout_milliseconds := 60000)$$
);

/* ------------------------------------------------------------------ */
/*  2. Auditoría                                                        */
/* ------------------------------------------------------------------ */

create table if not exists public.auditoria (
  id            bigint generated always as identity primary key,
  fecha         timestamptz not null default now(),
  tabla         text not null,
  registro      text not null,
  accion        text not null check (accion in ('alta', 'cambio', 'baja')),
  usuario_id    uuid,
  usuario_email text,
  -- alta/baja: la fila entera; cambio: {"campo": [antes, después]} solo de lo que cambió
  cambios       jsonb not null
);

create index if not exists auditoria_registro_idx on public.auditoria (tabla, registro, fecha desc);
create index if not exists auditoria_fecha_idx on public.auditoria (fecha desc);
create index if not exists auditoria_usuario_idx on public.auditoria (usuario_id, fecha desc);

alter table public.auditoria enable row level security;

drop policy if exists auditoria_ver on public.auditoria;
create policy auditoria_ver on public.auditoria
  for select to authenticated
  using ((select private.tiene_permiso('sistemas.auditoria.view')));
-- Nadie escribe a mano: solo el trigger (security definer). Sin políticas de insert/update/delete.

/** Trigger genérico. Argumentos: las columnas de la clave del registro (se unen con «|»). */
create or replace function private.auditar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_viejo jsonb;
  v_nuevo jsonb;
  v_fila jsonb;
  v_cambios jsonb := '{}'::jsonb;
  v_clave text := '';
  v_col text;
  i int;
begin
  -- Syncs y procesos con service role: no son cambios de una persona
  if v_uid is null then
    return null;
  end if;

  if tg_op <> 'INSERT' then v_viejo := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_nuevo := to_jsonb(new); end if;
  v_fila := coalesce(v_nuevo, v_viejo);

  for i in 0 .. tg_nargs - 1 loop
    v_clave := v_clave || case when i > 0 then '|' else '' end || coalesce(v_fila ->> tg_argv[i], '');
  end loop;

  if tg_op = 'UPDATE' then
    for v_col in select jsonb_object_keys(v_nuevo) loop
      -- Marcas de tiempo que se tocan solas no son un cambio
      continue when v_col in ('updated_at', 'actualizado_at', 'modificado_at');
      if (v_viejo -> v_col) is distinct from (v_nuevo -> v_col) then
        v_cambios := v_cambios || jsonb_build_object(v_col, jsonb_build_array(v_viejo -> v_col, v_nuevo -> v_col));
      end if;
    end loop;
    if v_cambios = '{}'::jsonb then
      return null;
    end if;
  else
    v_cambios := v_fila;
  end if;

  insert into public.auditoria (tabla, registro, accion, usuario_id, usuario_email, cambios)
  values (
    tg_table_name, v_clave,
    case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
    v_uid,
    (select email from public.usuarios where id = v_uid),
    v_cambios
  );
  return null;
exception when others then
  -- La auditoría nunca frena el cambio de la persona
  raise warning 'auditoria %: %', tg_table_name, sqlerrm;
  return null;
end;
$function$;

/** Engancha el trigger a una tabla (si existe) con su clave. */
create or replace function private.auditar_tabla(p_tabla text, variadic p_clave text[])
returns void
language plpgsql
as $function$
begin
  if to_regclass('public.' || p_tabla) is null then
    raise notice 'auditoria: no existe la tabla %', p_tabla;
    return;
  end if;
  execute format('drop trigger if exists auditoria_trg on public.%I', p_tabla);
  execute format(
    'create trigger auditoria_trg after insert or update or delete on public.%I for each row execute function private.auditar(%s)',
    p_tabla, (select string_agg(quote_literal(c), ', ') from unnest(p_clave) c)
  );
end;
$function$;

-- Tablas que se cargan a mano (las de los syncs no: las escribe la service role)
select private.auditar_tabla('usuarios', 'id');
select private.auditar_tabla('usuario_roles', 'usuario_id', 'rol_codigo');
select private.auditar_tabla('usuario_permisos', 'usuario_id', 'permiso_clave');
select private.auditar_tabla('rol_permisos', 'rol', 'permiso_clave');
select private.auditar_tabla('roles', 'codigo');
select private.auditar_tabla('config_app', 'clave');
select private.auditar_tabla('sql_conexion', 'id');
select private.auditar_tabla('locales', 'codigo');
select private.auditar_tabla('ordenes_compra', 'numero');
select private.auditar_tabla('clientes', 'id');
select private.auditar_tabla('guias', 'id');
select private.auditar_tabla('facturacion_fabrica', 'id');
select private.auditar_tabla('notas_credito', 'id');
select private.auditar_tabla('empleados', 'id');
select private.auditar_tabla('novedades', 'id');
select private.auditar_tabla('rrhh_carga_horaria', 'id');
select private.auditar_tabla('informes', 'id');
select private.auditar_tabla('informes_contactos', 'id');
select private.auditar_tabla('franquicias_clientes', 'cliente_id');
select private.auditar_tabla('requerimientos', 'id');
select private.auditar_tabla('objetivos_cargados', 'local', 'fecha');
select private.auditar_tabla('objetivos_feriados', 'id');
select private.auditar_tabla('mapeo_deposito', 'id');
select private.auditar_tabla('tapera_ocultos', 'remito', 'cliente', 'articulo', 'color', 'talle');
select private.auditar_tabla('transportes', 'id');
select private.auditar_tabla('salud_contactos', 'telefono');

/** Historial de un registro (botón «Historial» de cada pantalla). */
create or replace function public.historial_registro(p_tabla text, p_registro text)
returns setof public.auditoria
language sql
stable
security invoker
set search_path to 'public'
as $function$
  select * from public.auditoria
   where tabla = p_tabla and registro = p_registro
   order by fecha desc
   limit 200;
$function$;

grant execute on function public.historial_registro(text, text) to authenticated;

-- Se guarda un año (todos los días 04:10)
select cron.unschedule('auditoria-limpieza') where exists (select 1 from cron.job where jobname = 'auditoria-limpieza');
select cron.schedule('auditoria-limpieza', '10 4 * * *', $$delete from public.auditoria where fecha < now() - interval '1 year'$$);
