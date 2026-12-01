import { supabase } from '@/lib/supabase'
import { LOCAL_PLANILLA, iso } from '@/lib/horarios'
import { cargarVendedores } from '@/lib/tableroLocales'

/* ------------------------------------------------------------------ */
/*  Rank de legajos (RR. HH. → Carga horaria, 01/12/2026).              */
/*  Maqueta aprobada: mockups/carga-horaria-cargos.html.                */
/*  rank = 50 % conducta + 50 % tickets por hora                        */
/*  - conducta: 100 puntos menos las novedades de los últimos 6 meses   */
/*    (tabla novedades, `numero` = legajo).                              */
/*  - tickets/h: tickets del último mes de RR. HH. cerrado (26 al 25)    */
/*    ÷ horas trabajadas ese mes (marcaciones; si no hay, la carga      */
/*    horaria). En % contra el mejor de su grupo (tope 100 %):           */
/*    encargados + sub + cajeros  |  vendedores + PPP.                   */
/*    Tickets: Dragon por el Puente (FVEN = legajo), hoja 'vendedores'. */
/* ------------------------------------------------------------------ */

export type Cargo = 'enc' | 'sub' | 'caj' | 'ven' | 'ppp'
export const CARGOS: { k: Cargo; n: string; plural: string; max?: number; color: string; ic: string }[] = [
  { k: 'enc', n: 'Encargado', plural: 'Encargado', max: 1, color: '#f59e0b', ic: '★' },
  { k: 'sub', n: 'Sub encargado', plural: 'Sub encargado', max: 1, color: '#a855f7', ic: '☆' },
  { k: 'caj', n: 'Cajero', plural: 'Cajeros', color: '#06b6d4', ic: '$' },
  { k: 'ven', n: 'Vendedor', plural: 'Vendedores', color: '#3b82f6', ic: '●' },
  { k: 'ppp', n: 'PPP', plural: 'PPP', color: '#22c55e', ic: '◆' },
]
export const cargoDe = (k: Cargo) => CARGOS.find((c) => c.k === k)!

export type Grupo = 'caja' | 'venta'
export const grupoDe = (c: Cargo): Grupo => (c === 'enc' || c === 'sub' || c === 'caj' ? 'caja' : 'venta')
export const GRUPOS: Record<Grupo, string> = { caja: 'encargados, sub y cajeros', venta: 'vendedores y PPP' }

/** Novedades que restan puntos (las demás —vacaciones, licencia, cambios, embargo— no cuentan) */
export const NOVEDADES = [
  { k: 'tar', n: 'Tardanzas', peso: 2, motivos: ['TARDANZA'], color: '#eab308' },
  { k: 'aus', n: 'Ausentes', peso: 6, motivos: ['AUSENTE'], color: '#f97316' },
  { k: 'car', n: 'Carpeta médica', peso: 1, motivos: ['CARPETA MÉDICA', 'CARPETA MEDICA'], color: '#fb7185' },
  { k: 'ape', n: 'Apercibimientos', peso: 10, motivos: ['APERCIBIM', 'APERCIBIMIENTO'], color: '#a78bfa' },
  { k: 'sus', n: 'Suspensiones', peso: 20, motivos: ['SUSPENSION', 'SUSPENSIÓN'], color: '#ef4444' },
] as const
export const PESO_TICKETS = 50 // % del rank

/** Pesos editables (se guardan en el navegador): puntos que resta cada novedad y % del rank para tickets/h */
export interface Pesos { nov: number[]; tickets: number }
export const PESOS_DEF: Pesos = { nov: NOVEDADES.map((n) => n.peso), tickets: PESO_TICKETS }

export interface DatosRank {
  /** legajo → cantidad por novedad (mismo orden que NOVEDADES) */
  nov: Map<string, number[]>
  tickets: Map<string, number>
  horas: Map<string, number>
  /** legajos cuyas horas salen de las marcaciones del reloj */
  marcadas: Set<string>
  /** local de la planilla → venta del mes */
  ventaLocal: Map<string, number>
  periodo: { desde: string; hasta: string }
  /** Si los tickets no se pudieron leer (p. ej. el puente sin reiniciar) */
  errorTickets?: string
}

export interface Rank {
  conducta: number
  nov: number[]
  tickets: number
  horas: number
  /** De dónde salen las horas del mes */
  horasDe: 'marcadas' | 'cargadas' | 'contrato' | null
  tkHora: number | null
  /** tickets/h en % del mejor de su grupo (null = sin horas para calcular) */
  pct: number | null
  /** Si no hay pct, la mediana de su grupo que se usó para el rank */
  pctMediana: number | null
  puntaje: number
  puesto: number
}

/** Último mes de RR. HH. cerrado: del 26 de hace dos meses al 25 del mes pasado (o de este, si ya pasó el 25) */
function ultimoMesCerrado(hoy = new Date()): { desde: string; hasta: string } {
  const fin = hoy.getDate() > 25 ? new Date(hoy.getFullYear(), hoy.getMonth(), 25) : new Date(hoy.getFullYear(), hoy.getMonth() - 1, 25)
  const ini = new Date(fin.getFullYear(), fin.getMonth() - 1, 26)
  return { desde: iso(ini.getFullYear(), ini.getMonth(), ini.getDate()), hasta: iso(fin.getFullYear(), fin.getMonth(), fin.getDate()) }
}

async function paginar<T>(armar: (p: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let p = 0; ; p += 1000) {
    const { data, error } = await armar(p)
    if (error) throw new Error(error.message)
    const filas = (data as T[] | null) ?? []
    out.push(...filas)
    if (filas.length < 1000) break
  }
  return out
}

let cache: { en: number; datos: Promise<DatosRank> } | null = null

/** Lee novedades, tickets y horas (cache 10 min en la pestaña) */
export function leerDatosRank(): Promise<DatosRank> {
  if (cache && Date.now() - cache.en < 600_000) return cache.datos
  const datos = leer()
  cache = { en: Date.now(), datos }
  datos.catch(() => { cache = null })
  return datos
}

async function leer(): Promise<DatosRank> {
  const sb = supabase
  if (!sb) throw new Error('Supabase no está configurado.')
  const periodo = ultimoMesCerrado()
  const hoy = new Date()
  const seis = new Date(hoy.getFullYear(), hoy.getMonth() - 6, hoy.getDate())
  const desdeNov = iso(seis.getFullYear(), seis.getMonth(), seis.getDate())

  const motivoIdx = new Map<string, number>()
  NOVEDADES.forEach((n, i) => n.motivos.forEach((m) => motivoIdx.set(m, i)))

  const [novs, marcas, cargas, ventas] = await Promise.all([
    paginar<{ numero: string | null; motivo: string | null }>((p) =>
      sb.from('novedades').select('numero,motivo').gte('fecha', desdeNov).in('motivo', NOVEDADES.flatMap((n) => [...n.motivos])).order('id').range(p, p + 999)),
    paginar<{ legajo: string; horas: number | string }>((p) =>
      sb.from('rrhh_marcaciones').select('legajo,horas').gte('fecha', periodo.desde).lte('fecha', periodo.hasta).order('id').range(p, p + 999)),
    paginar<{ legajo: string; horas: number | string }>((p) =>
      sb.from('rrhh_carga_horaria').select('legajo,horas').eq('tipo', 'trabajo').gte('fecha', periodo.desde).lte('fecha', periodo.hasta).order('id').range(p, p + 999)),
    cargarVendedores(periodo.desde, periodo.hasta).then((r) => ({ ok: true as const, r }), (e: unknown) => ({ ok: false as const, e: e instanceof Error ? e.message : String(e) })),
  ])

  const nov = new Map<string, number[]>()
  for (const n of novs) {
    const leg = String(n.numero ?? '').trim()
    const i = motivoIdx.get(String(n.motivo ?? '').trim().toUpperCase())
    if (!leg || i == null) continue
    const v = nov.get(leg) ?? NOVEDADES.map(() => 0)
    v[i]++
    nov.set(leg, v)
  }

  // horas trabajadas: las marcadas; si el legajo no tiene marcaciones, las cargadas
  const sumar = (filas: { legajo: string; horas: number | string }[]) => {
    const m = new Map<string, number>()
    for (const f of filas) m.set(String(f.legajo).trim(), (m.get(String(f.legajo).trim()) ?? 0) + (Number(f.horas) || 0))
    return m
  }
  const horas = sumar(cargas)
  const marcadas = new Set<string>()
  for (const [leg, h] of sumar(marcas)) if (h > 0) { horas.set(leg, h); marcadas.add(leg) }

  const tickets = new Map<string, number>()
  const ventaLocal = new Map<string, number>()
  let errorTickets: string | undefined
  if (ventas.ok) {
    const caidos: string[] = []
    for (const l of ventas.r.locales) {
      if (!l.ok) { caidos.push(l.local); continue }
      ventaLocal.set(LOCAL_PLANILLA[l.local] ?? l.local, l.monto)
      for (const v of l.vendedores) tickets.set(v.legajo, (tickets.get(v.legajo) ?? 0) + v.tickets)
    }
    if (caidos.length) errorTickets = `No respondieron: ${caidos.join(', ')}`
  } else errorTickets = ventas.e

  return { nov, tickets, horas, marcadas, ventaLocal, periodo, errorTickets }
}

export const conductaDe = (nov: number[], p: Pesos = PESOS_DEF) => Math.max(0, 100 - nov.reduce((s, c, i) => s + c * (p.nov[i] ?? NOVEDADES[i].peso), 0))

/** Semanas que tiene un mes de RR. HH. (26 al 25), para pasar horas de contrato semanales a horas del mes */
const SEMANAS_MES = 4.33

/** Rank de cada legajo, comparando tickets/h dentro de su grupo.
 *  Horas: marcadas › cargadas › contrato semanal × 4,33. Sin ninguna, toma la mediana de su grupo. */
export function calcularRank(d: DatosRank, legajos: { legajo: string; cargo: Cargo; horasSem?: number | null }[], pesos: Pesos = PESOS_DEF): Map<string, Rank> {
  const base = new Map<string, Omit<Rank, 'pct' | 'pctMediana' | 'puntaje' | 'puesto'> & { grupo: Grupo }>()
  for (const { legajo, cargo, horasSem } of legajos) {
    if (base.has(legajo)) continue
    const nov = d.nov.get(legajo) ?? NOVEDADES.map(() => 0)
    const tickets = d.tickets.get(legajo) ?? 0
    const reales = d.horas.get(legajo) ?? 0
    const contrato = (horasSem ?? 0) * SEMANAS_MES
    const horas = reales > 0 ? reales : contrato
    base.set(legajo, {
      conducta: conductaDe(nov, pesos), nov, tickets, horas, tkHora: horas > 0 ? tickets / horas : null, grupo: grupoDe(cargo),
      horasDe: reales > 0 ? (d.marcadas?.has(legajo) ? 'marcadas' : 'cargadas') : contrato > 0 ? 'contrato' : null,
    })
  }
  const mejor: Record<Grupo, number> = { caja: 0, venta: 0 }
  for (const b of base.values()) if (b.tkHora != null) mejor[b.grupo] = Math.max(mejor[b.grupo], b.tkHora)
  const sinTickets = d.errorTickets != null && !d.tickets.size
  const pctDe = (b: { tkHora: number | null; grupo: Grupo }) => (sinTickets || b.tkHora == null || !mejor[b.grupo] ? null : Math.round((b.tkHora / mejor[b.grupo]) * 100))
  const mediana: Record<Grupo, number | null> = { caja: null, venta: null }
  for (const g of ['caja', 'venta'] as Grupo[]) {
    const v = [...base.values()].filter((b) => b.grupo === g).map(pctDe).filter((p): p is number => p != null).sort((a, b) => a - b)
    mediana[g] = v.length ? v[Math.floor(v.length / 2)] : null
  }
  const out = new Map<string, Rank>()
  for (const [leg, b] of base) {
    const pct = pctDe(b)
    // sin dato de tickets/h se toma la mediana de su grupo (así no queda arriba ni abajo de todo)
    const pctRank = pct ?? mediana[b.grupo]
    const puntaje = pctRank == null ? b.conducta : Math.round((b.conducta * (100 - pesos.tickets) + pctRank * pesos.tickets) / 100)
    out.set(leg, { conducta: b.conducta, nov: b.nov, tickets: b.tickets, horas: b.horas, horasDe: b.horasDe, tkHora: b.tkHora, pct, pctMediana: pct == null ? mediana[b.grupo] : null, puntaje, puesto: 0 })
  }
  ;[...out.entries()].sort((a, b) => b[1].puntaje - a[1].puntaje).forEach(([, r], i) => { r.puesto = i + 1 })
  return out
}

export const colorPuntaje = (s: number) => (s >= 85 ? 'text-emerald-500 bg-emerald-500/15' : s >= 65 ? 'text-amber-500 bg-amber-500/15' : 'text-red-400 bg-red-500/15')
export const colorPct = (p: number | null) => (p == null ? 'text-sub bg-surface2' : p >= 80 ? 'text-emerald-500 bg-emerald-500/15' : p >= 60 ? 'text-sky-400 bg-sky-500/15' : 'text-red-400 bg-red-500/15')

export function detalleRank(r: Rank, cargo: Cargo, pesos: Pesos = PESOS_DEF): string {
  const nv = NOVEDADES.map((n, i) => (r.nov[i] ? `${n.n} ${r.nov[i]} (−${r.nov[i] * (pesos.nov[i] ?? n.peso)})` : '')).filter(Boolean).join(' · ') || 'sin novedades'
  const origen = r.horasDe === 'marcadas' ? 'hs marcadas' : r.horasDe === 'cargadas' ? 'hs cargadas' : 'hs de contrato'
  const tk = r.pct == null
    ? `Tickets/h: sin dato (sin horas ni contrato)${r.pctMediana != null ? ` · para el rank se toma la mediana de ${GRUPOS[grupoDe(cargo)]}: ${r.pctMediana} %` : ''}`
    : `Tickets/h ${r.pct} % del mejor de ${GRUPOS[grupoDe(cargo)]}: ${r.tkHora!.toFixed(2).replace('.', ',')} (${r.tickets} tickets en ${Math.round(r.horas)} ${origen})`
  return `Rank #${r.puesto} · ${r.puntaje} pts\nConducta ${r.conducta} (últimos 6 meses): ${nv}\n${tk}\nRank = ${100 - pesos.tickets} % conducta + ${pesos.tickets} % tickets/h`
}
