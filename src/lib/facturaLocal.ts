/**
 * Locales > Facturación electrónica: cliente de POST /api/sql/factura-local, motor de promos (reglas de la tabla
 * PROMOS de Dragon que lee el Puente) y PDF del comprobante para compartir por WhatsApp o mail.
 */
import { supabase } from './supabase'

/** Locales con facturación por el hub (los mismos de puente-sql/facturacion-locales.js). */
export const LOCALES_FACTURA = [
  { codigo: '9DEJULIO', nombre: '9 de Julio' },
  { codigo: 'NVOCED', nombre: 'Nuevo Centro' },
]

export interface Valor { cod: string; nom: string; tipo: number; tarj: string; oper: string; grupo: string; usos: number }
export interface Vendedor { cod: string; nom: string }
export interface PromoParte { id: number; benef: boolean; cuantos: number }
export interface Promo { codigo: string; descrip: string; menor: boolean; recursiva: boolean; pct: number; auto: boolean; partes: PromoParte[] }
export interface Emisor { razon: string; cuit: string; domicilio: string; iva: string; iibb: string; inicio: string }
export interface DatosLocal {
  local: string
  nombre: string
  lista: string
  valores: Valor[]
  vendedores: Vendedor[]
  promos: Promo[]
  promosNoSoportadas: string[]
  emisor?: Emisor | null
  /** cajas con servicio de Dragon propio (web = la del servicio principal, compartida con la web) */
  cajas?: { nro: number; web: boolean }[]
  cajaSugerida?: number
}
export interface Variante { col: string; colDes: string; tal: string; stock: number }
export interface Articulo {
  encontrado: boolean
  codigo?: string
  art: string
  des: string
  precio: number
  color: string | null
  talle: string | null
  variantes: Variante[]
  /** código de promo -> participantes de la regla que cumple */
  promos: Record<string, number[]>
}
export interface ClienteDragon { cod: string; nom: string; cuit: string; email: string }
export interface Emitida {
  ok: true
  letra: string
  puntoDeVenta: number
  numero: number
  cae: string | null
  vtoCae: string | null
  total: number
  codigo: string | null
  fecha: string
  iva: number | null
  items: { articulo: string; des: string; color: string; talle: string; cantidad: number; precio: number; descuento: number; montoDescuento: number; monto: number }[]
  /** si Dragon la sacó por otro punto de venta que el del local */
  avisoPv?: string
  /** solo al volver a leer una factura de la API */
  pagos?: { nom: string; monto: number }[]
  cliente?: string
  /** caja por la que salió (la del servicio usado) */
  caja?: number
}
export interface Sugerencia { art: string; des: string; desAdic: string; stock: number; precio: number }
export interface FacturaListada {
  codigo: string
  tipo: 'FC' | 'NC'
  letra: string
  pv: number
  numero: number
  fecha: string
  hora: string
  cliente: string
  vendedor: string
  vendedorNom: string
  total: number
  signo: number
  anulado: boolean
  hub: boolean
  web: boolean
  /** IDCAJA de Dragon */
  caja?: number
  unidades: number
}
export type ResultadoEmision = Emitida | { ok: false; error: string; dudosa?: boolean; status?: number }

async function pedir<T>(cuerpo: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data } = await supabase.auth.getSession()
  const t = data.session?.access_token
  if (!t) throw new Error('Sesión vencida: volvé a entrar.')
  const res = await fetch('/api/sql/factura-local', {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
  const j = (await res.json().catch(() => null)) as (T & { error?: string; dudosa?: boolean }) | null
  if (!res.ok || !j) {
    const e = new Error(j?.error ?? `Error ${res.status}`) as Error & { dudosa?: boolean }
    e.dudosa = j?.dudosa === true
    throw e
  }
  return j
}

export const pedirDatos = (local: string) => pedir<DatosLocal>({ op: 'datos', local })
export const buscarArticulo = (local: string, codigo: string) => pedir<Articulo>({ op: 'articulo', local, codigo })
export const buscarCliente = (local: string, cuit: string) => pedir<ClienteDragon | null>({ op: 'cliente', local, cuit })
export const sugerirArticulos = (local: string, texto: string) => pedir<{ resultados: Sugerencia[] }>({ op: 'buscar', local, texto })
export const listarFacturas = (local: string, desde: string, hasta: string) =>
  pedir<{ desde: string; hasta: string; facturas: FacturaListada[] }>({ op: 'facturas', local, desde, hasta })
export interface Caja {
  desde: string
  hasta: string
  hub: { comprobantes: number; total: number }
  dragon: { comprobantes: number; total: number }
  formas: { cod: string; nom: string; hub: number; total: number }[]
}
export const leerCaja = (local: string, desde: string, hasta: string) => pedir<Caja>({ op: 'caja', local, desde, hasta })
export const leerFactura = (local: string, codigo: string) => pedir<Emitida>({ op: 'factura', local, codigo })
export const emitirFactura = (local: string, clave: string, factura: FacturaEnvio) => pedir<ResultadoEmision>({ op: 'emitir', local, clave, factura })

export interface FacturaEnvio {
  /** número de caja: el Puente manda la factura por el servicio de Dragon de esa caja */
  caja: number
  letra: 'A' | 'B'
  cliente: string
  vendedor: string
  email: string
  obs: string
  items: { articulo: string; color: string; talle: string; cantidad: number; descuento: number }[]
  pagos: { valor: string; monto: number; ultimos?: string; cupon?: string; cuotas?: number }[]
}

/* ------------------------------ Pesos ------------------------------ */

export const pesos = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n)
/** "$ 83.997" mientras se escribe -> 83997 (sin centavos) */
export const leerPesos = (t: string) => Number(t.replace(/\D/g, '')) || 0
export const escribirPesos = (n: number) => (n ? `$ ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(n))}` : '')
const r2 = (n: number) => Math.round(n * 100) / 100

/** ¿La forma de pago es tarjeta (pide últimos 4 y cupón)? */
export const esTarjeta = (v: Valor | undefined) => !!v && (v.tarj === 'C' || v.tarj === 'D' || v.grupo === 'TARJ') && !!v.oper

/* ------------------------------ Promos ------------------------------ */

export interface Linea { key: string; art: Articulo; color: string; talle: string; cantidad: number }
export interface PromoAplicada { codigo: string; descrip: string; pct: number; beneficio: number; lineas: string[] }
export interface CalculoPromos {
  aplicadas: PromoAplicada[]
  /** key de la línea -> descuentos por unidad (pct de cada unidad con promo) */
  porLinea: Record<string, { pct: number; codigo: string }[]>
  cerca: { codigo: string; descrip: string }[]
  descuento: number
}

interface Unidad { key: string; precio: number; promos: Record<string, number[]>; usada: boolean }

/** Una pasada de una promo sobre las unidades libres: arma grupos mientras pueda (recursiva). */
function aplicarPromo(p: Promo, unidades: Unidad[], salida: { key: string; pct: number; codigo: string }[]): number {
  let total = 0
  for (;;) {
    const libres = unidades.filter((u) => !u.usada && u.promos[p.codigo])
    // Un participante = una unidad. Se llenan con las de mayor precio (como Dragon).
    const grupo: Unidad[] = []
    for (const parte of p.partes) {
      const u = libres
        .filter((x) => !grupo.includes(x) && x.promos[p.codigo].includes(parte.id))
        .sort((a, b) => b.precio - a.precio)[0]
      if (!u) return total
      grupo.push(u)
    }
    // Reparto dentro del grupo: a quién le toca el beneficio (al de menor precio si la promo lo dice).
    let mejor: Unidad[] | null = null
    let mejorBen = 0
    const permutar = (resto: Unidad[], armado: Unidad[]) => {
      if (!resto.length) {
        if (!armado.every((u, i) => u.promos[p.codigo].includes(p.partes[i].id))) return
        const ben = armado.reduce((s, u, i) => s + (p.partes[i].cuantos > 0 ? (u.precio * p.pct) / 100 : 0), 0)
        if (mejor === null || (p.menor ? ben < mejorBen : ben > mejorBen)) {
          mejor = armado
          mejorBen = ben
        }
        return
      }
      resto.forEach((u, i) => permutar([...resto.slice(0, i), ...resto.slice(i + 1)], [...armado, u]))
    }
    permutar(grupo, [])
    if (!mejor) return total
    ;(mejor as Unidad[]).forEach((u, i) => {
      u.usada = true
      if (p.partes[i].cuantos > 0) salida.push({ key: u.key, pct: p.pct, codigo: p.codigo })
    })
    total += mejorBen
    if (!p.recursiva) return total
  }
}

export function calcularPromos(lineas: Linea[], promos: Promo[]): CalculoPromos {
  const unidades = (): Unidad[] =>
    lineas.flatMap((l) => Array.from({ length: l.cantidad }, () => ({ key: l.key, precio: l.art.precio, promos: l.art.promos, usada: false })))
  const relevantes = promos.filter((p) => lineas.some((l) => l.art.promos[p.codigo]))
  // Varias promos compiten por las mismas prendas: se prueba cada orden (si son pocas) y queda el que más descuenta.
  const ordenes: Promo[][] = []
  const permutar = (resto: Promo[], armado: Promo[]) => {
    if (!resto.length) return void ordenes.push(armado)
    resto.forEach((p, i) => permutar([...resto.slice(0, i), ...resto.slice(i + 1)], [...armado, p]))
  }
  if (relevantes.length <= 5) permutar(relevantes, [])
  else ordenes.push([...relevantes].sort((a, b) => b.pct - a.pct))

  let mejor = { total: -1, salida: [] as { key: string; pct: number; codigo: string }[], us: [] as Unidad[] }
  for (const orden of ordenes) {
    const us = unidades()
    const salida: { key: string; pct: number; codigo: string }[] = []
    let total = 0
    for (const p of orden) total += aplicarPromo(p, us, salida)
    if (total > mejor.total) mejor = { total, salida, us }
  }

  const porLinea: CalculoPromos['porLinea'] = {}
  const aplicadas = new Map<string, PromoAplicada>()
  for (const s of mejor.salida) {
    ;(porLinea[s.key] ??= []).push({ pct: s.pct, codigo: s.codigo })
    const l = lineas.find((x) => x.key === s.key)!
    const p = promos.find((x) => x.codigo === s.codigo)!
    const a = aplicadas.get(s.codigo) ?? { codigo: s.codigo, descrip: p.descrip, pct: p.pct, beneficio: 0, lineas: [] }
    a.beneficio = r2(a.beneficio + (l.art.precio * s.pct) / 100)
    if (!a.lineas.includes(l.art.art)) a.lineas.push(l.art.art)
    aplicadas.set(s.codigo, a)
  }
  // Promo cerca: le falta una sola prenda para armarse (con las que sobran)
  const cerca: CalculoPromos['cerca'] = []
  for (const p of relevantes) {
    if (aplicadas.has(p.codigo)) continue
    const libres = (mejor.us.length ? mejor.us : unidades()).filter((u) => !u.usada && u.promos[p.codigo])
    if (libres.length && p.partes.length - libres.length === 1) cerca.push({ codigo: p.codigo, descrip: p.descrip })
  }
  return { aplicadas: [...aplicadas.values()], porLinea, cerca, descuento: r2(mejor.total > 0 ? mejor.total : 0) }
}

/** Renglones para Dragon: una línea con promo se parte en unidades con y sin descuento. */
export function renglonesDragon(lineas: Linea[], calc: CalculoPromos): FacturaEnvio['items'] {
  const out: FacturaEnvio['items'] = []
  for (const l of lineas) {
    const descs = calc.porLinea[l.key] ?? []
    const porPct = new Map<number, number>()
    for (const d of descs) porPct.set(d.pct, (porPct.get(d.pct) ?? 0) + 1)
    const sin = l.cantidad - descs.length
    const base = { articulo: l.art.art, color: l.color, talle: l.talle }
    if (sin > 0) out.push({ ...base, cantidad: sin, descuento: 0 })
    for (const [pct, n] of porPct) out.push({ ...base, cantidad: n, descuento: pct })
  }
  return out
}

/* ------------------------------ PDF ------------------------------ */

/** PNG (data URL) del QR, dibujado con qrcode.react fuera de pantalla */
export async function qrPng(valor: string): Promise<string | null> {
  const [{ createElement }, { createRoot }, { flushSync }, { QRCodeCanvas }] = await Promise.all([
    import('react'), import('react-dom/client'), import('react-dom'), import('qrcode.react'),
  ])
  const div = document.createElement('div')
  const root = createRoot(div)
  try {
    flushSync(() => root.render(createElement(QRCodeCanvas, { value: valor, size: 240, marginSize: 1 })))
    return div.querySelector('canvas')?.toDataURL('image/png') ?? null
  } finally {
    root.unmount()
  }
}

const TIPO_CMP: Record<string, number> = { A: 1, B: 6 }
const pad = (n: number | string, l: number) => String(n).padStart(l, '0')

/** Datos del QR de ARCA (RG 4892): https://www.afip.gob.ar/fe/qr/?p=<base64 del JSON> */
export function urlQrArca(e: Emitida, emisor: Emisor | null | undefined, docRec?: { tipo: number; nro: number }): string | null {
  const cuit = Number(String(emisor?.cuit ?? '').replace(/\D/g, ''))
  if (!cuit || !e.cae) return null
  const json = {
    ver: 1,
    fecha: e.fecha,
    cuit,
    ptoVta: Number(e.puntoDeVenta),
    tipoCmp: TIPO_CMP[e.letra] ?? 6,
    nroCmp: Number(e.numero),
    importe: Number(e.total),
    moneda: 'PES',
    ctz: 1,
    ...(docRec ? { tipoDocRec: docRec.tipo, nroDocRec: docRec.nro } : { tipoDocRec: 99, nroDocRec: 0 }),
    tipoCodAut: 'E',
    codAut: Number(e.cae),
  }
  return `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(json))}`
}

export const nombreComprobante = (e: Emitida) => `Factura ${e.letra} ${pad(e.puntoDeVenta, 5)}-${pad(e.numero, 8)}`

/** '/Date(1796785200000-0300)/' o ISO -> dd/mm/aaaa */
export function fechaDragon(v: string | null): string {
  if (!v) return ''
  const m = /Date\((-?\d+)/.exec(v)
  const d = m ? new Date(Number(m[1]) - 3 * 3600_000) : new Date(v)
  return Number.isNaN(d.getTime()) ? v : d.toISOString().slice(0, 10).split('-').reverse().join('/')
}

export async function pdfFactura(
  e: Emitida,
  o: { emisor: Emisor | null | undefined; local: string; cliente: string; vendedor: string; pagos: { nom: string; monto: number }[]; qrPng: string | null },
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: [80, 200 + e.items.length * 9] })
  const W = 80
  let y = 8
  const linea = (t: string, tam = 8, estilo: 'normal' | 'bold' = 'normal', alin: 'left' | 'center' | 'right' = 'left', x = 4) => {
    doc.setFont('helvetica', estilo)
    doc.setFontSize(tam)
    const partes = doc.splitTextToSize(t, W - 8) as string[]
    for (const p of partes) {
      doc.text(p, alin === 'center' ? W / 2 : alin === 'right' ? W - 4 : x, y, { align: alin })
      y += tam * 0.45
    }
  }
  const sep = () => {
    doc.setDrawColor(150)
    doc.line(4, y - 1, W - 4, y - 1)
    y += 2
  }
  const em = o.emisor
  linea(em?.razon || 'MITO', 11, 'bold', 'center')
  if (em?.cuit) linea(`CUIT ${em.cuit}${em.iva ? ` · ${em.iva}` : ''}`, 7, 'normal', 'center')
  if (em?.domicilio) linea(em.domicilio, 7, 'normal', 'center')
  if (em?.iibb) linea(`IIBB ${em.iibb}${em.inicio ? ` · Inicio act. ${em.inicio}` : ''}`, 7, 'normal', 'center')
  linea(`Local ${o.local}`, 7, 'normal', 'center')
  y += 1
  sep()
  linea(`FACTURA ${e.letra}`, 12, 'bold', 'center')
  linea(`Cód. ${pad(TIPO_CMP[e.letra] ?? 6, 3)} · N° ${pad(e.puntoDeVenta, 5)}-${pad(e.numero, 8)}`, 8, 'normal', 'center')
  linea(`Fecha ${e.fecha.split('-').reverse().join('/')}`, 8, 'normal', 'center')
  y += 1
  sep()
  linea(`Cliente: ${o.cliente}`, 8)
  if (o.vendedor) linea(`Vendedor: ${o.vendedor}`, 8)
  y += 1
  sep()
  for (const it of e.items) {
    linea(`${it.des || it.articulo}`, 8, 'bold')
    linea(`${it.articulo} ${it.color}/${it.talle} · ${it.cantidad} x ${pesos(it.precio)}`, 7)
    if (it.montoDescuento) linea(`Promo -${it.descuento}%: -${pesos(it.montoDescuento)}`, 7)
    y -= 3.2
    linea(pesos(it.monto), 8, 'bold', 'right')
    y += 1
  }
  sep()
  if (e.iva) linea(`IVA contenido: ${pesos(e.iva)}`, 7, 'normal', 'right')
  linea(`TOTAL ${pesos(e.total)}`, 12, 'bold', 'right')
  y += 1
  for (const p of o.pagos) linea(`${p.nom}: ${pesos(p.monto)}`, 7, 'normal', 'right')
  y += 1
  sep()
  if (o.qrPng) {
    doc.addImage(o.qrPng, 'PNG', W / 2 - 15, y, 30, 30)
    y += 33
  }
  linea(`CAE ${e.cae ?? '—'}`, 9, 'bold', 'center')
  if (e.vtoCae) linea(`Vto. CAE ${fechaDragon(e.vtoCae)}`, 8, 'normal', 'center')
  linea('Comprobante autorizado por ARCA', 7, 'normal', 'center')
  return doc.output('blob')
}

/* ------------------------------ Remitos a otros locales ------------------------------ */

export interface DatosRemito {
  local: string
  nombre: string
  pv: number
  destinos: { cod: string; nom: string; usos: number }[]
  motivos: { cod: string; nom: string; usos: number }[]
  vendedores: Vendedor[]
}
export interface RemitoListado {
  codigo: string; pv: number; numero: number; fecha: string; hora: string; destino: string; destinoNom: string
  motivo: string; motivoNom: string; vendedor: string; vendedorNom: string; anulado: boolean; hub: boolean; obs: string; unidades: number
}
export interface RemitoEnvio {
  destino: string
  motivo: string
  vendedor: string
  obs: string
  items: { articulo: string; color: string; talle: string; cantidad: number }[]
}
export type ResultadoRemito =
  | { ok: true; puntoDeVenta: number; numero: number; codigo: string | null; destino: string; unidades: number; avisoPv?: string }
  | { ok: false; error: string; dudosa?: boolean; status?: number }

export const pedirDatosRemito = (local: string) => pedir<DatosRemito>({ op: 'remito_datos', local })
export const listarRemitos = (local: string, desde: string, hasta: string) => pedir<{ remitos: RemitoListado[] }>({ op: 'remitos', local, desde, hasta })
export const detalleRemito = (local: string, codigo: string) =>
  pedir<{ items: { art: string; des: string; color: string; talle: string; cantidad: number }[] }>({ op: 'remito_detalle', local, codigo })
export const generarRemito = (local: string, clave: string, remito: RemitoEnvio) => pedir<ResultadoRemito>({ op: 'remitir', local, clave, remito })
export const nombreRemito = (pv: number, numero: number) => `Remito R ${pad(pv, 4)}-${pad(numero, 8)}`
