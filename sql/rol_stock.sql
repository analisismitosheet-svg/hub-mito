-- =====================================================
-- Área Stock + rol «stock» (04/12/2026)
-- - area_stock.view: ver el área Stock en el menú (y el acceso directo
--   Control de Locales, que también cuelga del área Stock en areas.ts).
-- - stock.remitos.view: Stock → Remitos entre locales (/stock/remitos).
-- El admin ve todo sin permisos. Se asigna el rol a Lucas
-- (stock.indonesiashop@gmail.com) sin quitarle los que ya tiene.
-- Idempotente.
-- =====================================================

insert into public.permisos (clave, modulo, accion, label, orden) values
  ('area_stock.view', 'area_stock', 'view', 'Ver el área Stock', 950),
  ('stock.remitos.view', 'stock', 'view', 'Remitos entre locales: ver los remitos con diferencia', 951)
on conflict (clave) do update set label = excluded.label;

insert into public.roles (codigo, nombre, es_admin, protegido, orden)
values ('stock', 'Stock', false, false, 100)
on conflict (codigo) do nothing;

insert into public.rol_permisos (rol, permiso_clave) values
  ('stock', 'area_stock.view'),
  ('stock', 'stock.remitos.view')
on conflict do nothing;

insert into public.usuario_roles (usuario_id, rol_codigo)
select u.id, 'stock' from public.usuarios u
where lower(u.email) = 'stock.indonesiashop@gmail.com'
on conflict do nothing;
