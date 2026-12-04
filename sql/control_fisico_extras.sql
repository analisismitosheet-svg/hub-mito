-- ============================================================================
-- Control físico · colores y talles que NO están en el picking (04/12/2026)
--
-- En los artículos que ya vienen con color y talle (ej. ADIDAS), el operario
-- puede agregar en la grilla otro color o talle que encontró en el piso. Eso
-- no es un renglón del picking: se guarda acá y private.cf_lineas lo devuelve
-- como un renglón con picking 0 y contado = lo que encontró, así cuenta como
-- SOBRANTE en todos lados (lista, terminar, Controles físicos, Excel) sin
-- tocar el picking. Precio: el promedio del artículo en la OC.
--
-- Aplicar: node scripts/supabase-sql.mjs qwlugajzxrrwckrqlrjp sql/control_fisico_extras.sql
-- Idempotente.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.control_fisico_extras (
  control_id         uuid NOT NULL REFERENCES public.control_fisico (id) ON DELETE CASCADE,
  codigo             text NOT NULL,   -- pedido de compra (picking_entregas.codigo)
  articulo           text NOT NULL,
  color              text NOT NULL,
  talle              text NOT NULL,
  color_desc         text,
  cantidad           numeric NOT NULL CHECK (cantidad > 0 AND cantidad = trunc(cantidad)),
  actualizado_por    uuid,
  actualizado_nombre text,
  actualizado_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (control_id, codigo, articulo, color, talle)
);
-- Sin acceso directo: todo por RPC (igual que control_fisico_lineas)
ALTER TABLE public.control_fisico_extras ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.control_fisico_extras FROM anon, authenticated;

-- ---------------------------------------------------------------- renglones
-- El picking vivo + precio de la OC + lo contado, y al final los extras (picking 0)
CREATE OR REPLACE FUNCTION private.cf_lineas(p_factura text)
RETURNS TABLE(codigo text, numero text, articulo text, descripcion text, color text, talle text,
              picking numeric, precio numeric, requiere_desglose boolean,
              contado numeric, motivo text, desglose jsonb, actualizado_nombre text, actualizado_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH pk AS (
    SELECT e.codigo, upper(btrim(i.articulo)) AS articulo, btrim(coalesce(i.color, '')) AS color,
           btrim(coalesce(i.talle, '')) AS talle, sum(i.cantidad) AS picking
      FROM public.picking_entregas e
      JOIN public.picking_entregas_items i ON i.entrega_id = e.id
     WHERE e.factura_clave = p_factura AND e.anulado_at IS NULL
     GROUP BY 1, 2, 3, 4
    HAVING sum(i.cantidad) <> 0
  ),
  ctrl AS (SELECT c.id FROM public.control_fisico c WHERE c.factura_clave = p_factura)
  SELECT * FROM (
    SELECT pk.codigo, pc.numero::text, pk.articulo, a.descripcion, pk.color, pk.talle, pk.picking,
           pr.precio, private.cf_requiere_desglose(pk.color, pk.talle),
           l.contado, l.motivo, l.desglose, l.actualizado_nombre, l.actualizado_at
      FROM pk
      LEFT JOIN public.pedidos_compra pc ON pc.codigo = pk.codigo
      LEFT JOIN public.articulos a ON a.id_art = pk.articulo
      LEFT JOIN LATERAL (
        SELECT round(coalesce(sum(ci.precio * ci.cantidad) / nullif(sum(ci.cantidad), 0), max(ci.precio)), 2) AS precio
          FROM public.pedidos_compra_items ci
         WHERE ci.codigo = pk.codigo AND upper(btrim(ci.articulo)) = pk.articulo
           AND btrim(coalesce(ci.color, '')) = pk.color AND btrim(coalesce(ci.talle, '')) = pk.talle
      ) pr ON true
      LEFT JOIN ctrl ON true
      LEFT JOIN public.control_fisico_lineas l
        ON l.control_id = ctrl.id AND l.codigo = pk.codigo AND l.articulo = pk.articulo
       AND l.color = pk.color AND l.talle = pk.talle
    UNION ALL
    -- Lo que apareció en el piso y no está en el picking: picking 0 → sobrante
    SELECT x.codigo, pc.numero::text, x.articulo, a.descripcion, x.color, x.talle, 0::numeric,
           pr.precio, false,
           x.cantidad, NULL::text, NULL::jsonb, x.actualizado_nombre, x.actualizado_at
      FROM ctrl
      JOIN public.control_fisico_extras x ON x.control_id = ctrl.id
      LEFT JOIN public.pedidos_compra pc ON pc.codigo = x.codigo
      LEFT JOIN public.articulos a ON a.id_art = x.articulo
      LEFT JOIN LATERAL (
        SELECT round(coalesce(sum(ci.precio * ci.cantidad) / nullif(sum(ci.cantidad), 0), max(ci.precio)), 2) AS precio
          FROM public.pedidos_compra_items ci
         WHERE ci.codigo = x.codigo AND upper(btrim(ci.articulo)) = x.articulo
      ) pr ON true
     WHERE NOT EXISTS (SELECT 1 FROM pk WHERE pk.codigo = x.codigo AND pk.articulo = x.articulo
                                           AND pk.color = x.color AND pk.talle = x.talle)
  ) r
  ORDER BY r.articulo, r.color, r.talle, r.numero
$$;
REVOKE ALL ON FUNCTION private.cf_lineas(text) FROM anon, public;

-- ---------------------------------------------------------------- guardar extras
-- Reemplaza los extras de un artículo (pedido + artículo) por los que vienen:
-- p_items = [{color, color_desc, talle, cantidad}]; [] = sacarlos todos.
-- Solo para artículos del picking que vienen con color y talle, y combinaciones
-- que no estén en el picking (esas se cuentan en su renglón).
CREATE OR REPLACE FUNCTION public.control_fisico_extras_guardar(
  p_factura  text,
  p_codigo   text,
  p_articulo text,
  p_items    jsonb
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_art    text := upper(btrim(coalesce(p_articulo, '')));
  v_ctrl   public.control_fisico%ROWTYPE;
  v_el     jsonb;
  v_color  text;
  v_talle  text;
  v_cant   numeric;
  v_combos text[] := '{}';
BEGIN
  IF NOT private.cf_cuenta() THEN RAISE EXCEPTION 'Sin permiso para hacer el control físico'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Lista de colores y talles inválida'; END IF;

  IF NOT EXISTS (SELECT 1 FROM private.cf_lineas(p_factura) l
                  WHERE l.codigo = p_codigo AND l.articulo = v_art AND l.picking <> 0 AND NOT l.requiere_desglose) THEN
    RAISE EXCEPTION 'Ese artículo no está en el picking de la factura (o se desglosa)';
  END IF;

  INSERT INTO public.control_fisico (factura_clave, recepcion_clave, iniciado_por, iniciado_nombre)
  VALUES (p_factura,
          (SELECT r.clave FROM public.recepcion_indo r
            WHERE private.factura_clave(r.proveedor, r.n_factura) = p_factura
            ORDER BY r.fecha_ingreso DESC NULLS LAST LIMIT 1),
          auth.uid(), private.cf_mi_nombre())
  ON CONFLICT (factura_clave) DO NOTHING;
  SELECT * INTO v_ctrl FROM public.control_fisico c WHERE c.factura_clave = p_factura FOR UPDATE;
  IF v_ctrl.estado = 'terminado' THEN RAISE EXCEPTION 'Este control físico ya está terminado'; END IF;

  DELETE FROM public.control_fisico_extras x
   WHERE x.control_id = v_ctrl.id AND x.codigo = p_codigo AND x.articulo = v_art;

  FOR v_el IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant := (v_el->>'cantidad')::numeric;
    IF v_cant IS NULL OR v_cant <> trunc(v_cant) OR v_cant < 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    CONTINUE WHEN v_cant = 0;
    v_color := upper(btrim(coalesce(v_el->>'color', '')));
    v_talle := upper(btrim(coalesce(v_el->>'talle', '')));
    IF private.cf_requiere_desglose(v_color, v_talle) THEN
      RAISE EXCEPTION 'Cada cantidad lleva color y talle';
    END IF;
    IF (v_color || '|' || v_talle) = ANY (v_combos) THEN RAISE EXCEPTION 'Color y talle repetidos: % %', v_color, v_talle; END IF;
    v_combos := v_combos || (v_color || '|' || v_talle);
    IF EXISTS (SELECT 1 FROM private.cf_lineas(p_factura) l
                WHERE l.codigo = p_codigo AND l.articulo = v_art AND l.color = v_color AND l.talle = v_talle AND l.picking <> 0) THEN
      RAISE EXCEPTION 'El color % talle % ya está en el picking: se cuenta en su casilla', v_color, v_talle;
    END IF;
    INSERT INTO public.control_fisico_extras
      (control_id, codigo, articulo, color, talle, color_desc, cantidad, actualizado_por, actualizado_nombre, actualizado_at)
    VALUES (v_ctrl.id, p_codigo, v_art, v_color, v_talle, nullif(btrim(coalesce(v_el->>'color_desc', '')), ''),
            v_cant, auth.uid(), private.cf_mi_nombre(), now());
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.control_fisico_extras_guardar(text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_fisico_extras_guardar(text, text, text, jsonb) TO authenticated;

COMMIT;
