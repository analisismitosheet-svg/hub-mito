-- Rol administracion: ve todo el área Administración (01/12/2026)
--
-- Flexxus y Tablero locales habían quedado sin rol (solo admin o individual). Pedido:
-- quien tiene el rol administracion (ej. bancos@) tiene que ver todo lo del área.

insert into public.rol_permisos (rol, permiso_clave)
values ('administracion', 'flexxus.view'),
       ('administracion', 'flexxus.clasificar'),
       ('administracion', 'tablero_locales.view')
on conflict do nothing;
