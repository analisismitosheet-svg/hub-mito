# UI y estilo

- Estilo **glass** en todo el hub; pantallas al 100 % del ancho del dispositivo.
- Tema claro/oscuro: clase `:root.light` + tokens CSS (`--surface`, `--surface-solid`…). Los brillos de fondo usan la clase `.glow` (nunca `.light`, choca con el tema).
- **Íconos sin colores repetidos** en una misma pantalla: usar `coloresUnicos()`.
- `BotonFlotante`: botón movible a voluntad (Facturación fábrica).
- Accesos directos del menú principal van abajo (`enMenu`).
- **Contraste en tema claro**: `src/tema-claro-contraste.css` (generado por `node scripts/generar-tema-claro.mjs`) oscurece en claro los textos de color pensados para fondo oscuro (`text-lime-300`, `text-amber-200`…, y los `style={{ color }}` con colores de Tailwind). Dentro de fondos que siguen oscuros (video, `bg-black`, botones de color lleno) quedan como están. Al usar un tono de color nuevo en texto, volver a correr el script.
- Verde flúor (`lime`) = llegó de más; rojo = cancelado/faltante; ámbar = saldo pendiente.
- Antes de cambios visuales grandes el usuario suele pedir un mockup HTML (`mockups/`).
