-- =====================================================
-- Locales → Remitir mercadería (09/12/2026)
-- - locales.remitos.view: ver /locales/remitos y generar remitos R a otros locales por la
--   API REST de Dragon del local (vía Puente SQL, api/sql/factura-local, ops remito_*).
-- Igual que la facturación: por ahora solo 9 de Julio tiene el servicio REST, así que se da
-- individual al usuario del local y no al rol «locales». El admin ve todo y elige la base.
-- Idempotente.
-- =====================================================

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('locales.remitos.view', 'locales', 'view', 'Remitir mercadería: remitos del local a otros locales por Dragon', 961)
on conflict (clave) do update set label = excluded.label;

insert into public.usuario_permisos (usuario_id, permiso_clave, efecto)
select u.id, 'locales.remitos.view', 'grant' from public.usuarios u
where lower(u.email) = '9dejulio.indonesiashop@gmail.com'
on conflict do nothing;
