-- Órdenes de compras: «Validación Dto. Compras» la tildan solo Administración y el admin (04/12/2026).
--   Antes la tildaba también Compras (ordenes_compra.compras), o sea quien creaba la OC se la validaba sola
--   (ej. OC 15554 y 15556 de fran chiranna, tildadas segundos después de crearlas).
--   Ahora el paso pide ordenes_compra.tildar (rol administracion + Cecilia; el admin tiene todo).
--   «Aceptada por el proveedor» también pasa a ser solo de Administración (decían «Le toca a: Compras»).

update public.permisos
   set label = 'Órdenes de compras: tildar validación y aceptada (solo Administración)'
 where clave = 'ordenes_compra.tildar';

create or replace function public.oc_paso(p_numero integer, p_paso text, p_hecho boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.ordenes_compra;
  permiso text := case p_paso
    when 'valid' then 'ordenes_compra.tildar'  -- solo Administración / admin (04/12/2026)
    when 'acep' then 'ordenes_compra.tildar'   -- también solo Administración / admin (04/12/2026)
    when 'env' then 'ordenes_compra.flexxus'  -- «Enviada al proveedor» es de Administración (03/12/2026)
    when 'acomp' then 'ordenes_compra.autorizar_compra'
    when 'autor' then 'ordenes_compra.autorizar'
    when 'f_oc' then 'ordenes_compra.flexxus' when 'f_rem' then 'ordenes_compra.flexxus' when 'f_fac' then 'ordenes_compra.flexxus' end;
  nombres jsonb := '{"valid":"Validación Dto. Compras","acomp":"Autorización de compra","autor":"Autorización financiera","env":"Enviada al proveedor","acep":"Aceptada por el proveedor","f_oc":"OC cargada en Flexxus","f_rem":"Remito cargado en Flexxus","f_fac":"Factura cargada en Flexxus"}';
begin
  if permiso is null then raise exception 'Paso inválido'; end if;
  if not (private.tengo_permiso(permiso)
          or (p_paso in ('env', 'acep') and private.tengo_permiso('ordenes_compra.tildar'))) then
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
