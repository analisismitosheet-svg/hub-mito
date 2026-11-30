-- ============================================================================
-- Repo diaria de locales: se saca la lista de precios elegible (30/11/2026)
-- Se había agregado en sql/repo_auto_listas.sql (commit 4ae4ee5), pero era para la
-- Reposición automática de FRANQUICIAS (sql/franquicias_lista_precio.sql). La repo de
-- los locales sigue como siempre: la lista del último pedido VTD del local.
-- Antes de esto se reaplican repo_auto_guardar (sql/repo_auto_no_correr_en_el_acto.sql)
-- y repo_auto_pendiente (sql/repo_auto_feriados.sql), que no usan estas columnas.
-- ============================================================================
alter table public.repo_auto_config drop constraint if exists repo_auto_lista_ok;
alter table public.repo_auto_config drop column if exists repo_lista;
alter table public.repo_auto_config drop column if exists repo_listas;
