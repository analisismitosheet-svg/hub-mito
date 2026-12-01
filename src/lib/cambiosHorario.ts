/* Cambios de horario (RR. HH. / Locales): cuentas de tramos, hueco, cobertura y horas extra.
 * Los tramos van en minutos desde las 0 h: [inicio, fin). Un horario de texto es «10:00-14:00 17:00-21:00».
 * Todo sin fechas: el día lo pone quien llama. */
import { pad, parsearHora, tramosDe } from '@/lib/horarios'

export type Evento = 'antes' | 'tarde' | 'falta' | 'rato' | 'cambio' | 'extra'
export type Comp = 'pagar' | 'devuelve' | 'arreglan'
export type CompMotivo = Comp | 'eleccion'
export type Tramo = [number, number]

export const EVENTOS: { id: Evento; t: string; d: string; c: string }[] = [
  { id: 'antes', t: 'Se va antes', d: 'Hasta qué hora se queda', c: '#f87171' },
  { id: 'tarde', t: 'Llega tarde', d: 'A qué hora entra', c: '#fb923c' },
  { id: 'falta', t: 'No viene', d: 'Falta todo el turno', c: '#ef4444' },
  { id: 'rato', t: 'Sale un rato', d: 'De qué hora a qué hora', c: '#f59e0b' },
  { id: 'cambio', t: 'Cambia el horario', d: 'Hace otro horario ese día', c: '#14b8a6' },
  { id: 'extra', t: 'Hace horas extra', d: 'Se queda de más', c: '#8b5cf6' },
]
export const COMPS: Record<CompMotivo, string> = {
  eleccion: 'El local elige', pagar: 'Siempre se pagan', devuelve: 'Siempre se devuelven', arreglan: 'Arreglan entre ellos',
}
export const OPCIONES_COMP: { v: Comp; t: string }[] = [
  { v: 'pagar', t: 'Pagar horas extra' },
  { v: 'devuelve', t: 'Se le devuelven otro día' },
  { v: 'arreglan', t: 'Arreglan entre ellos' },
]

export const aMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))
export const aHora = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`
/** 14:00 → «14», 14:30 → «14:30» (pasada la medianoche vuelve a 0: 30 h → «6») */
export const horaCorta = (m: number) => `${Math.floor(m / 60) % 24}${m % 60 ? `:${pad(m % 60)}` : ''}`
/** 90 → «1 h 30», 120 → «2 h» */
export const duracionTxt = (m: number) => (m % 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)}` : `${m / 60} h`)
export const tramosTxt = (ts: Tramo[]) => ts.map(([a, b]) => `${horaCorta(a)} a ${horaCorta(b)}`).join(' y ')

/** «10:00-14:00 17:00-21:00» → [[600, 840], [1020, 1260]] (si pasa la medianoche, el fin pasa de 1440) */
export function aTramos(horario: string | null | undefined): Tramo[] {
  return tramosDe(horario).map(([a, b]) => {
    const x = aMinutos(a); let y = aMinutos(b)
    if (y <= x) y += 1440
    return [x, y] as Tramo
  })
}
export const aHorario = (ts: Tramo[]) => (ts.length ? ts.map(([a, b]) => `${aHora(a)}-${aHora(b)}`).join(' ') : null)
export const largo = (ts: Tramo[]) => ts.reduce((s, [a, b]) => s + Math.max(0, b - a), 0)
export const solapa = (a: Tramo, b: Tramo) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))

/** Junta tramos que se tocan o se pisan */
export function unir(ts: Tramo[]): Tramo[] {
  const o = ts.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: Tramo[] = []
  for (const t of o) {
    const u = out[out.length - 1]
    if (u && t[0] <= u[1]) u[1] = Math.max(u[1], t[1])
    else out.push([t[0], t[1]])
  }
  return out
}
/** a − b */
export function restar(a: Tramo[], b: Tramo[]): Tramo[] {
  let res = unir(a)
  for (const [x, y] of unir(b)) {
    res = res.flatMap(([p, q]): Tramo[] => {
      if (y <= p || x >= q) return [[p, q]]
      const out: Tramo[] = []
      if (x > p) out.push([p, x])
      if (y < q) out.push([y, q])
      return out
    })
  }
  return res
}

/** La parte de un tramo que cae dentro de otros (ej. 10 a 21 dentro de 10 a 14 y 17 a 21 → los dos) */
export const recortar = (t: Tramo, dentro: Tramo[]): Tramo[] =>
  unir(dentro).map(([a, b]) => [Math.max(a, t[0]), Math.min(b, t[1])] as Tramo).filter(([a, b]) => b > a)

/** Una hora escrita («14», «14:30») en minutos, o null */
export function horaEscrita(t: string): number | null {
  const h = parsearHora(t)
  return h && h !== 'error' ? aMinutos(h) : null
}

/**
 * Lo que trabaja ese día según el evento, a partir de lo que tenía (plan).
 * Devuelve null si faltan datos o no tiene sentido (ej. «se va antes» a una hora fuera de su horario).
 */
export function trabajaSegun(evento: Evento, plan: Tramo[], a: number | null, b: number | null): Tramo[] | null {
  const ini = plan[0]?.[0], fin = plan[plan.length - 1]?.[1]
  switch (evento) {
    case 'falta': return plan.length ? [] : null
    case 'antes': return a != null && ini != null && a > ini && a < fin! ? restar(plan, [[a, fin!]]) : null
    case 'tarde': return a != null && ini != null && a > ini && a < fin! ? restar(plan, [[ini, a]]) : null
    case 'rato': return a != null && b != null && b > a && plan.some((t) => solapa(t, [a, b]) > 0) ? restar(plan, [[a, b]]) : null
    case 'cambio': return a != null && b != null && b !== a ? [[a, b > a ? b : b + 1440]] : null
    case 'extra': return a != null && b != null && b > a ? unir([...plan, [a, b]]) : null
  }
}

/** Lo que falta cubrir: lo que no tapan los tramos de los que cubren */
export const faltante = (hueco: Tramo[], cubren: Tramo[]) => restar(hueco, cubren)

// ---------- horas extra ----------
export type Area = 'fabrica' | 'locales'
/** Fábrica, Polo 52 y depósitos se pagan como fábrica; el resto, como locales */
export const areaDe = (local: string | null | undefined): Area =>
  /FABRICA|POLO|DEPOSITO|INDO|PRODUCCION/i.test(local ?? '') ? 'fabrica' : 'locales'

export interface Valores { sem_diurna: number; sem_nocturna: number; finde_diurna: number; finde_nocturna: number; nocturno_desde: string; nocturno_hasta: string }
export interface Extra { total: number; diurnas: number; nocturnas: number; plata: number }

/** Minutos de un tramo que caen en el horario nocturno (ej. 21 a 6) */
export function minutosNocturnos(t: Tramo, desde = '21:00', hasta = '06:00'): number {
  const d = aMinutos(desde), h = aMinutos(hasta)
  const ventanas: Tramo[] = h <= d ? [[d, 1440 + h], [d - 1440, h]] : [[d, h]]
  return ventanas.reduce((s, v) => s + solapa(t, v), 0)
}

/**
 * Horas extra de un tramo redondeadas: fábrica por bloques de 30 min, locales solo horas enteras.
 * `finde` = sábado, domingo o feriado. Sin valores, la plata da 0.
 */
export function calcularExtra(t: Tramo, area: Area, finde: boolean, v?: Valores | null): Extra {
  const bloque = area === 'fabrica' ? 30 : 60
  const red = (m: number) => Math.floor(m / bloque) * bloque
  const total = red(t[1] - t[0])
  const noct = Math.min(total, red(minutosNocturnos(t, v?.nocturno_desde, v?.nocturno_hasta)))
  const diur = total - noct
  const plata = v ? (diur / 60) * (finde ? v.finde_diurna : v.sem_diurna) + (noct / 60) * (finde ? v.finde_nocturna : v.sem_nocturna) : 0
  return { total, diurnas: diur, nocturnas: noct, plata }
}

export const pesos = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
/** Nombre de carpeta seguro para Storage (igual que translate(...) en SQL): MUÑOZ → MUNOZ, NVO CENTRO → NVO_CENTRO */
export const carpetaLocal = (local: string) =>
  local.replace(/Ñ/g, 'N').replace(/Á/g, 'A').replace(/É/g, 'E').replace(/Í/g, 'I').replace(/Ó/g, 'O').replace(/Ú/g, 'U').replace(/ /g, '_')
