// Genera src/tema-claro-contraste.css: en tema claro (:root.light) los textos de color
// pensados para el fondo oscuro (lime-300, amber-200, emerald-400...) se ven lavados o
// directamente no se leen sobre blanco. Este script busca en src/ todas las clases
// text-<color>-<tono> que se usan y les asigna, solo en claro, un tono oscuro legible.
//
// Correr de nuevo cuando se agreguen colores nuevos:  node scripts/generar-tema-claro.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import twColors from 'tailwindcss/colors.js'
import twConfig from '../tailwind.config.js'

const ORIGINAL = { ...twColors, ...twConfig.theme.extend.colors }

// Paleta de Tailwind v3 (los tonos destino) + brand/accent de tailwind.config.js
const P = {
  red: { 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b' },
  orange: { 700: '#c2410c', 800: '#9a3412' },
  amber: { 700: '#b45309', 800: '#92400e' },
  yellow: { 700: '#a16207', 800: '#854d0e' },
  lime: { 700: '#4d7c0f', 800: '#3f6212' },
  green: { 700: '#15803d', 800: '#166534' },
  emerald: { 700: '#047857', 800: '#065f46' },
  teal: { 700: '#0f766e', 800: '#115e59' },
  cyan: { 700: '#0e7490', 800: '#155e75' },
  sky: { 700: '#0369a1', 800: '#075985' },
  blue: { 600: '#2563eb', 800: '#1e40af' },
  indigo: { 600: '#4f46e5', 800: '#3730a3' },
  violet: { 600: '#7c3aed', 800: '#5b21b6' },
  purple: { 600: '#9333ea', 800: '#6b21a8' },
  fuchsia: { 600: '#c026d3', 800: '#86198f' },
  pink: { 600: '#db2777', 800: '#9d174d' },
  rose: { 600: '#e11d48', 800: '#9f1239' },
  brand: { 600: '#e11d2e', 800: '#991b1b' },
  accent: { 600: '#ea580c', 700: '#c2410c', 800: '#9a3412' },
  slate: { 600: '#475569' },
  gray: { 600: '#4b5563' },
  zinc: { 600: '#52525b' },
  neutral: { 600: '#525252' },
  stone: { 600: '#57534e' },
}
// Tonos "chillones" (verdes, amarillos, celestes): sobre blanco necesitan el 700 hasta en el 500/600
const BRILLANTES = new Set(['lime', 'yellow', 'amber', 'orange', 'green', 'emerald', 'teal', 'cyan', 'sky', 'accent'])
const NEUTROS = new Set(['slate', 'gray', 'zinc', 'neutral', 'stone'])

function destino(color, tono) {
  if (NEUTROS.has(color)) return tono <= 500 ? P[color][600] : null
  if (tono <= 200) return P[color][800]
  if (BRILLANTES.has(color)) return tono <= 600 ? P[color][700] : null
  return tono <= 500 ? P[color][600] : null
}

// Contextos que siguen siendo oscuros en tema claro (video, cámaras, encabezados negros,
// botones de color lleno): ahí el texto claro se lee bien y no se toca.
const SOLIDOS = []
for (const c of Object.keys(P)) if (!NEUTROS.has(c)) for (const t of [500, 600, 700, 800, 900]) SOLIDOS.push(`[class~="bg-${c}-${t}"]`)
const OSCUROS = [
  '.bg-black', '.bg-neutral-950', '.bg-neutral-900', '.bg-zinc-900',
  ...[55, 60, 65, 70, 75, 80, 85, 90].map((n) => `[class~="bg-black/${n}"]:not(.fixed)`),
  ...SOLIDOS,
].join(', ')

// Todas las clases text-<color>-<tono>[/alfa] (y hover:) que aparecen en src/
const RE = /(?:^|[\s"'`{(])((?:hover:)?text-([a-z]+)-(\d{2,3})(?:\/(\d+))?)(?=[\s"'`})]|$)/g
const clases = new Map()
function recorrer(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) recorrer(p)
    else if (/\.(tsx?|jsx?)$/.test(f)) for (const m of readFileSync(p, 'utf8').matchAll(RE)) clases.set(m[1], m)
  }
}
recorrer('src')

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ')
const esc = (s) => s.replace(/[:/]/g, (c) => '\\' + c)
const reglas = []
for (const [clase, m] of [...clases].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
  const [, , color, tonoTxt, alfa] = m
  if (!P[color]) continue
  const hex = destino(color, Number(tonoTxt))
  const orig = ORIGINAL[color]?.[tonoTxt]
  if (!hex || !orig) continue
  const hover = clase.startsWith('hover:')
  const a = alfa ? Number(alfa) / 100 : 'var(--tw-text-opacity, 1)'
  reglas.push(
    `:root.light .${esc(clase)}${hover ? ':hover' : ''} { --tc-orig: rgb(${hexRgb(orig)} / ${a}); color: var(--tc-oscuro, rgb(${hexRgb(hex)} / ${a})); }`,
  )
}

// Colores puestos en línea (style={{ color: '#84cc16' }}: áreas, permisos, tarjetas de
// estados...). El navegador escribe el atributo como "color: rgb(132, 204, 22);", así que
// se reconocen por el texto del atributo (al principio o después de "; ", para no
// confundirse con background-color). !important porque el estilo en línea gana siempre.
const enLinea = []
for (const color of Object.keys(P)) {
  for (const tono of NEUTROS.has(color) ? [300, 400] : [200, 300, 400, 500, 600]) {
    const orig = ORIGINAL[color]?.[tono]
    const hex = destino(color, tono)
    if (!orig || !hex || typeof orig !== 'string') continue
    const rgb = hexRgb(orig).replaceAll(' ', ', ')
    enLinea.push(
      `:root.light :is([style^="color: rgb(${rgb})"], [style*="; color: rgb(${rgb})"]) { --tc-orig: rgb(${rgb}); color: var(--tc-oscuro, ${hex}) !important; }`,
    )
  }
}
reglas.push(...enLinea)

const css = `/* GENERADO por scripts/generar-tema-claro.mjs — no editar a mano.
   Tema claro: los textos de color pensados para fondo oscuro pasan a un tono oscuro
   legible sobre blanco (contraste AA). Dentro de fondos que siguen oscuros (video,
   encabezados negros, botones de color lleno) vuelven a su color original: ahí
   --tc-oscuro toma el --tc-orig del propio elemento. */
:root.light :is(${OSCUROS}),
:root.light :is(${OSCUROS}) * { --tc-oscuro: var(--tc-orig); }
${reglas.join('\n')}
`
writeFileSync('src/tema-claro-contraste.css', css)
console.log(`${reglas.length} reglas → src/tema-claro-contraste.css`)
