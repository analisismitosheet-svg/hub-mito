-- Repo de Indo por corte (lunes y jueves) — 10/12/2026.
--
-- Antes Indo donaba en la cascada de todos los días pero veía la repo recién el lunes o el
-- jueves; para entonces parte del stock ya se había ido y le pedían cosas que no tenía
-- (hoy: 11 de 50 u. pendientes sin stock en Dragon). Ahora, como la repo de Mayorista:
--   * la cascada diaria corre sin Indo y lo que los locales no cubren se guarda acá
--     (indo_repo_falta, una fila por día de venta + local + SKU);
--   * lunes y jueves el Puente suma lo guardado y lo reparte con el stock de Dragon de ese
--     momento (puente-sql/repo-indo.js) en un lote «AAMMDD - REPO INDO dd AL dd-mm»;
--   * lo pendiente de Indo que ya no tiene stock pasa a ✕ Faltante automático
--     (transfer_items.auto_sin_stock): Indo no lo ve y no le cuenta en las estadísticas.

alter table public.transfer_items add column if not exists auto_sin_stock boolean not null default false;

create table if not exists public.indo_repo_falta (
  id bigint generated always as identity primary key,
  dia date not null,              -- día de venta (el de la cascada)
  base text not null,             -- local (código de la cascada: NVOCED, ESPINOD…)
  articulo text not null,
  color text not null default '',
  talle text not null default '',
  descripcion text,
  material text,
  cantidad integer not null check (cantidad > 0),
  creado_at timestamptz not null default now(),
  usado_at timestamptz,           -- cuándo entró en una repo de Indo (haya o no habido stock)
  usado_lote uuid references public.transfer_lotes(id) on delete set null,
  unique (dia, base, articulo, color, talle)
);
create index if not exists indo_repo_falta_sin_usar on public.indo_repo_falta (dia) where usado_at is null;
alter table public.indo_repo_falta enable row level security;
-- Sin policies: solo se usa por las funciones del Puente (security definer).

-- ---------------------------------------------------------------------------
-- Puente: guarda lo sin cubrir de la cascada de un día (reemplaza lo de ese día si se reintenta).
-- Si ese día ya entró en una repo de Indo, no toca nada.
-- ---------------------------------------------------------------------------
create or replace function public.indo_falta_registrar_puente(p_token text, p_dia date, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_dia is null then raise exception 'Falta el día' using errcode = '22023'; end if;
  if exists (select 1 from public.indo_repo_falta where dia = p_dia and usado_at is not null) then
    return jsonb_build_object('usado', true);
  end if;
  delete from public.indo_repo_falta where dia = p_dia;
  insert into public.indo_repo_falta (dia, base, articulo, color, talle, descripcion, material, cantidad)
  select p_dia, upper(btrim(x->>'base')), btrim(x->>'articulo'), coalesce(btrim(x->>'color'), ''), coalesce(btrim(x->>'talle'), ''),
         max(nullif(btrim(coalesce(x->>'descripcion', '')), '')), max(nullif(btrim(coalesce(x->>'material', '')), '')), sum((x->>'cantidad')::int)
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
   where coalesce(btrim(x->>'base'), '') <> '' and coalesce(btrim(x->>'articulo'), '') <> ''
     and coalesce((x->>'cantidad')::int, 0) > 0
   group by 1, 2, 3, 4, 5;
  get diagnostics v_n = row_count;
  return jsonb_build_object('usado', false, 'renglones', v_n);
end $$;
revoke all on function public.indo_falta_registrar_puente(text, date, jsonb) from public;
grant execute on function public.indo_falta_registrar_puente(text, date, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Puente: lo que necesita la repo de Indo del corte.
--   faltas     = lo sin cubrir guardado y sin usar (10 días)
--   pendientes = renglones de Indo pendientes (los mismos que ve Mi repo: lotes de 7 días)
--   hechos_hoy = renglones de Indo tildados ✓ Hecho hoy (para descontar los que no tienen remito)
-- ---------------------------------------------------------------------------
create or replace function public.indo_corte_datos_puente(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_hoy timestamptz := date_trunc('day', now() at time zone 'America/Argentina/Cordoba') at time zone 'America/Argentina/Cordoba';
  v_desde timestamptz := private.deposito_desde('INDO');
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'faltas', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'dia', f.dia, 'base', f.base, 'articulo', f.articulo, 'color', f.color,
                                          'talle', f.talle, 'cantidad', f.cantidad, 'descripcion', f.descripcion, 'material', f.material))
        from public.indo_repo_falta f
       where f.usado_at is null and f.dia >= (now() at time zone 'America/Argentina/Cordoba')::date - 10), '[]'::jsonb),
    'pendientes', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'lote_creado', l.created_at, 'destino', upper(btrim(i.destino)),
                                          'articulo', btrim(i.articulo), 'color', btrim(coalesce(i.color, '')),
                                          'talle', btrim(coalesce(i.talle, '')), 'cantidad', i.cantidad))
        from public.transfer_lotes l
        join public.transfer_items i on i.lote_id = l.id
       where l.created_at >= now() - interval '7 days' and l.created_at >= v_desde
         and upper(btrim(coalesce(i.origen, ''))) in ('INDOD', 'INDO', 'DEPO', 'DEPOSITO')
         and coalesce(i.estado, 'pendiente') = 'pendiente' and coalesce(i.cantidad, 0) > 0), '[]'::jsonb),
    'hechos_hoy', coalesce((
      select jsonb_agg(jsonb_build_object('destino', upper(btrim(i.destino)), 'articulo', btrim(i.articulo),
                                          'color', btrim(coalesce(i.color, '')), 'talle', btrim(coalesce(i.talle, '')),
                                          'cantidad', i.cantidad))
        from public.transfer_items i
        join public.transfer_lotes l on l.id = i.lote_id
       where l.created_at >= now() - interval '30 days'
         and upper(btrim(coalesce(i.origen, ''))) in ('INDOD', 'INDO', 'DEPO', 'DEPOSITO')
         and i.estado = 'hecho' and i.hecho_at >= v_hoy), '[]'::jsonb)
  );
end $$;
revoke all on function public.indo_corte_datos_puente(text) from public;
grant execute on function public.indo_corte_datos_puente(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Puente: carga la repo de Indo del corte (todo junto):
--   lote nuevo (si hay renglones; si el nombre ya existe en 7 días no repite nada),
--   lo sin cubrir usado queda marcado y los pendientes viejos sin stock → ✕ Faltante automático.
-- ---------------------------------------------------------------------------
create or replace function public.indo_corte_cargar_puente(p_token text, p_nombre text, p_items jsonb, p_faltas bigint[], p_sin_stock uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_lote jsonb := null;
  v_id uuid := null;
  v_sin integer := 0;
begin
  if not private.clave_sync_ok('puente', p_token) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    v_lote := private.cascada_crear_lote(p_nombre, 'Repo Indo por corte (automática, lunes y jueves)', p_items, null);
    if (v_lote->>'repetido')::boolean then
      return v_lote || jsonb_build_object('lote_id', v_lote->>'id');
    end if;
    v_id := (v_lote->>'id')::uuid;
  end if;

  update public.indo_repo_falta
     set usado_at = now(), usado_lote = v_id
   where id = any(coalesce(p_faltas, '{}')) and usado_at is null;

  update public.transfer_items
     set estado = 'faltante', hecho = false, hecho_at = now(), hecho_por = null, auto_sin_stock = true
   where id = any(coalesce(p_sin_stock, '{}'))
     and coalesce(estado, 'pendiente') = 'pendiente'
     and upper(btrim(coalesce(origen, ''))) in ('INDOD', 'INDO', 'DEPO', 'DEPOSITO');
  get diagnostics v_sin = row_count;

  return coalesce(v_lote, jsonb_build_object('repetido', false, 'renglones', 0, 'unidades', 0))
         || jsonb_build_object('lote_id', v_id, 'sin_stock', v_sin);
end $$;
revoke all on function public.indo_corte_cargar_puente(text, text, jsonb, bigint[], uuid[]) from public;
grant execute on function public.indo_corte_cargar_puente(text, text, jsonb, bigint[], uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Depósito (Mi repo y Repos Depósito): los faltantes automáticos «sin stock» no se muestran
-- ni cuentan en las estadísticas de Indo. Misma definición de antes + ese filtro.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.deposito_transferencias(p_deposito text DEFAULT 'INDO'::text)
 RETURNS TABLE(id uuid, lote_id uuid, lote_nombre text, lote_motivo text, lote_creado timestamp with time zone, destino text, articulo text, descripcion text, color text, talle text, cantidad integer, estado text, hecho_at timestamp with time zone, hecho_por uuid, hecho_por_nombre text, hecho_por_legajo text, escaneadas integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locs text[] := private.locales_deposito(p_deposito);
BEGIN
  IF cardinality(v_locs) = 0 THEN RETURN; END IF;
  RETURN QUERY
  SELECT i.id, l.id, l.nombre, l.motivo, l.created_at,
         i.destino, i.articulo, i.descripcion, i.color, i.talle, i.cantidad,
         coalesce(i.estado, 'pendiente'), i.hecho_at, i.hecho_por,
         coalesce(e.nombre, u.nombre, u.email), u.legajo, coalesce(es.escaneadas, 0)
    FROM public.transfer_lotes l
    JOIN public.transfer_items i ON i.lote_id = l.id
    LEFT JOIN public.transfer_escaneos_deposito es ON es.item_id = i.id
    LEFT JOIN public.usuarios u ON u.id = i.hecho_por
    LEFT JOIN LATERAL (
      SELECT em.nombre FROM public.empleados em
       WHERE u.legajo IS NOT NULL AND em.legajo = u.legajo
       ORDER BY (em.estado_legajo IN ('NOMINA ACTIVA', 'PLANES ACTIVOS')) DESC
       LIMIT 1
    ) e ON true
   WHERE l.created_at >= now() - interval '30 days'
     AND l.created_at >= private.deposito_desde(p_deposito)
     AND upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)
     AND NOT i.auto_sin_stock
   ORDER BY l.created_at DESC, i.orden;
END;
$function$;

CREATE OR REPLACE FUNCTION public.transferencias_deposito_items(p_deposito text DEFAULT 'INDO'::text)
 RETURNS TABLE(id uuid, lote_id uuid, lote_nombre text, lote_creado timestamp with time zone, origen text, destino text, articulo text, descripcion text, color text, talle text, cantidad integer, estado text, hecho_at timestamp with time zone, escaneadas integer, juntado_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locs text[] := private.locales_deposito(p_deposito);
BEGIN
  IF cardinality(v_locs) = 0 THEN RETURN; END IF;
  RETURN QUERY
  SELECT i.id, l.id, l.nombre, l.created_at, i.origen, i.destino, i.articulo, i.descripcion, i.color, i.talle,
         i.cantidad, coalesce(i.estado, 'pendiente'), i.hecho_at, coalesce(e.escaneadas, 0), i.juntado_at
    FROM public.transfer_lotes l
    JOIN public.transfer_items i ON i.lote_id = l.id
    LEFT JOIN public.transfer_escaneos_deposito e ON e.item_id = i.id
   WHERE l.created_at >= now() - interval '7 days'
     AND l.created_at >= private.deposito_desde(p_deposito)
     AND upper(trim(coalesce(i.origen, ''))) = ANY(v_locs)
     AND NOT i.auto_sin_stock
     AND (coalesce(i.estado, 'pendiente') = 'pendiente' OR i.hecho_at >= date_trunc('day', now() AT TIME ZONE 'America/Argentina/Cordoba') AT TIME ZONE 'America/Argentina/Cordoba')
   ORDER BY l.created_at, i.destino, i.articulo, i.color, i.talle;
END;
$function$;
