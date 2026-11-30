-- Tienda mayorista (cf-zimith-mayorista.vercel.app): administradores de la tienda.
-- 28/11/2026. Los carga el admin desde el panel de la tienda (/admin → Administradores).
-- Sirven para: (1) entrar a la tienda como admin con su número de Telegram y
--              (2) recibir por Telegram el aviso de cada registro nuevo de cliente.
-- Tabla CERRADA: RLS prendido y sin políticas; solo la usa src/lib/tiendaClientesApi.ts con la service_role.

create table if not exists public.tienda_admins (
  id uuid primary key default gen_random_uuid(),
  -- número de Telegram normalizado como en telegram_vinculos (ej. 543512400630)
  telefono text not null unique check (telefono ~ '^\d{10,15}$'),
  nombre text not null check (char_length(nombre) between 2 and 60),
  activo boolean not null default true,
  creado_at timestamptz not null default now(),
  creado_por text
);

alter table public.tienda_admins enable row level security;
revoke all on public.tienda_admins from anon, authenticated;

-- el admin de siempre (el que ya estaba fijo en la configuración)
insert into public.tienda_admins (telefono, nombre, creado_por)
values ('543512400630', 'Admin', 'migración 28/11')
on conflict (telefono) do nothing;
