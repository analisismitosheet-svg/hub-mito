-- =====================================================
-- Locales → Facturación electrónica (09/12/2026)
-- - locales.facturacion.view: ver la pantalla /locales/facturacion y emitir facturas
--   electrónicas por la API REST de Dragon del local (vía Puente SQL, api/sql/factura-local).
-- Por ahora solo 9 de Julio tiene el servicio REST: se da individual al usuario del local
-- (9dejulio.indonesiashop@gmail.com), no al rol «locales», para que los demás locales no vean
-- una pantalla que todavía no les anda. El admin ve todo sin permisos y elige la base.
-- Idempotente.
-- =====================================================

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('locales.facturacion.view', 'locales', 'view', 'Facturación electrónica: emitir facturas del local por Dragon', 960)
on conflict (clave) do update set label = excluded.label;

insert into public.usuario_permisos (usuario_id, permiso_clave, efecto)
select u.id, 'locales.facturacion.view', 'grant' from public.usuarios u
where lower(u.email) = '9dejulio.indonesiashop@gmail.com'
on conflict do nothing;
