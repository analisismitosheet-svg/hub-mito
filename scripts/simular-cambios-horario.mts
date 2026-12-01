/**
 * Simulación de la planilla de cambios de horario (RR. HH. / Locales) sin tocar la base.
 * Reproduce lo que hace CargarCambio.tsx al validar y lo que hace rrhh_resolver_cambio al aprobar,
 * con un local inventado. Un escenario por caso (y sus bordes).
 *
 *   npx esbuild scripts/simular-cambios-horario.mts --bundle --platform=node --format=esm --outfile=%TEMP%/sim.mjs && node %TEMP%/sim.mjs
 */
import {
  aHorario, aTramos, areaDe, calcularExtra, duracionTxt, faltante, horaEscrita, largo, recortar, restar, solapa,
  trabajaSegun, tramosTxt, unir, type Comp, type Evento, type Tramo, type Valores,
} from '../src/lib/cambiosHorario'

// ---------- datos inventados ----------
type Tipo = 'trabajo' | 'franco' | 'vacaciones' | 'licencia' | 'falta'
const LOCAL = 'NVO CENTRO'
const CARGA: Record<string, { horario: string | null; tipo: Tipo; local: string }> = {
  ANA: { horario: '10:00-14:00 17:00-21:00', tipo: 'trabajo', local: LOCAL },
  BETO: { horario: '14:00-22:00', tipo: 'trabajo', local: LOCAL },
  CARO: { horario: null, tipo: 'franco', local: LOCAL },
  DANI: { horario: null, tipo: 'vacaciones', local: LOCAL },
  EMI: { horario: '06:00-14:00', tipo: 'trabajo', local: 'FABRICA' },
}
const MOTIVOS = {
  medico: { nombre: 'Médico / enfermedad', reemplazo: true, descuenta: false, comp: 'eleccion' },
  tramite: { nombre: 'Trámite', reemplazo: true, descuenta: true, comp: 'eleccion' },
  familiar: { nombre: 'Familiar', reemplazo: true, descuenta: true, comp: 'eleccion' },
  transporte: { nombre: 'Llegada tarde (transporte)', reemplazo: false, descuenta: true, comp: 'eleccion' },
  franco: { nombre: 'Cambio de franco', reemplazo: true, descuenta: false, comp: 'devuelve' },
  gente: { nombre: 'Mucha gente / inventario', reemplazo: false, descuenta: false, comp: 'pagar' },
} as const
const VAL: Valores = { sem_diurna: 5000, sem_nocturna: 6500, finde_diurna: 7500, finde_nocturna: 9000, nocturno_desde: '21:00', nocturno_hasta: '06:00' }

const planDe = (l: string): Tramo[] => (CARGA[l]?.tipo === 'trabajo' ? aTramos(CARGA[l].horario) : [])

// ---------- lo mismo que CargarCambio.tsx ----------
interface Caso { titulo: string; quien: string; evento: Evento; a?: string; b?: string; motivo: keyof typeof MOTIVOS; finde?: boolean; cubren?: { leg: string; de: string; a: string; comp?: Comp }[] }
function evaluar(c: Caso) {
  const plan = planDe(c.quien)
  const A = horaEscrita(c.a ?? ''), B = horaEscrita(c.b ?? '')
  const trabaja = trabajaSegun(c.evento, plan, A, B)
  const hueco: Tramo[] = trabaja && c.evento !== 'extra' ? restar(plan, trabaja) : []
  const extraPropia: Tramo[] = trabaja && c.evento === 'extra' ? restar(trabaja, plan) : []
  const mo = MOTIVOS[c.motivo]
  const compFija = mo.comp !== 'eleccion' ? mo.comp : null
  const necesita = mo.reemplazo && hueco.length > 0
  const problemas: string[] = [], tramosOk: Tramo[] = [], lineas: string[] = []
  const filas = (c.cubren ?? []).map((x) => {
    const de = horaEscrita(x.de), a = horaEscrita(x.a)
    if (de == null || a == null || a <= de) { problemas.push('falta el horario de alguien que cubre'); return null }
    const ts = recortar([de, a], hueco), suPlan = planDe(x.leg)   // igual que la pantalla: se toma solo lo del hueco
    if (x.leg === c.quien) { problemas.push('es la misma persona'); return null }
    if (['vacaciones', 'licencia', 'falta'].includes(CARGA[x.leg].tipo)) { problemas.push(`${x.leg} está de ${CARGA[x.leg].tipo}`); return null }
    if (!ts.length) { problemas.push(`${x.leg}: ese horario no cae en lo que hay que cubrir`); return null }
    if (suPlan.some((y) => ts.some((t) => solapa(t, y) > 0))) { problemas.push(`${x.leg} ya trabaja en ese horario`); return null }
    tramosOk.push(...ts)
    const area = areaDe(CARGA[x.leg].local)
    const comp = compFija ?? x.comp ?? 'pagar'
    const exs = ts.map((t) => calcularExtra(t, area, !!c.finde, VAL))
    const ex = { total: exs.reduce((s, e) => s + e.total, 0), nocturnas: exs.reduce((s, e) => s + e.nocturnas, 0), plata: exs.reduce((s, e) => s + e.plata, 0) }
    const tipo = CARGA[x.leg].tipo
    const recorte = largo(ts) < a - de ? ` (puso ${x.de} a ${x.a}, se toma eso)` : ''
    lineas.push(`${x.leg} (${tipo}) cubre ${tramosTxt(ts)}${recorte} · ${comp}${comp === 'pagar' ? ` → ${duracionTxt(ex.total)} paga ($ ${Math.round(ex.plata)})${ex.nocturnas ? `, ${duracionTxt(ex.nocturnas)} nocturnas` : ''}` : ''}`)
    return ts.map((t) => ({ leg: x.leg, t }))
  })
  const faltan = necesita ? faltante(hueco, tramosOk) : []
  const falta: string[] = []
  if (!trabaja) falta.push(!plan.length && c.evento !== 'cambio' && c.evento !== 'extra' ? `no tiene horario ese día (${CARGA[c.quien].tipo})` : 'las horas tienen que caer dentro de su horario')
  if (necesita && faltan.length) falta.push(`falta cubrir ${tramosTxt(faltan)}`)
  if (necesita) falta.push(...problemas)

  // ---------- aprobar: igual que rrhh_resolver_cambio ----------
  let aprobado: Record<string, string> | null = null
  if (!falta.length && trabaja) {
    aprobado = {}
    aprobado[c.quien] = aHorario(trabaja) ?? `falta (tenía ${aHorario(plan)})`
    const cob = c.evento === 'extra' ? [] : necesita ? filas.flatMap((f) => f ?? []) : []
    // igual que enviar(): el día del que cubre junta todas sus filas
    for (const k of cob) aprobado[k.leg] = aHorario(unir([...planDe(k.leg), ...cob.filter((y) => y.leg === k.leg).map((y) => y.t)])) ?? ''
    if (c.evento === 'extra') {
      const ex = extraPropia.map((t) => calcularExtra(t, areaDe(CARGA[c.quien].local), !!c.finde, VAL))
      lineas.push(`${c.quien} hace ${duracionTxt(largo(extraPropia))} de más → paga ${duracionTxt(ex.reduce((s, e) => s + e.total, 0))} ($ ${Math.round(ex.reduce((s, e) => s + e.plata, 0))})`)
    }
  }
  return { plan, trabaja, hueco, extraPropia, mo, lineas, falta, aprobado }
}

// ---------- escenarios ----------
const CASOS: Caso[] = [
  // Se va antes
  { titulo: 'Se va antes: Ana se va 19 por médico, Caro (franco) cubre 19-21', quien: 'ANA', evento: 'antes', a: '19', motivo: 'medico', cubren: [{ leg: 'CARO', de: '19', a: '21' }] },
  { titulo: 'Se va antes: Ana se va 15 (en el corte del mediodía)', quien: 'ANA', evento: 'antes', a: '15', motivo: 'tramite', cubren: [{ leg: 'CARO', de: '17', a: '21', comp: 'devuelve' }] },
  { titulo: 'Se va antes: Ana se va 22 (después de su salida)', quien: 'ANA', evento: 'antes', a: '22', motivo: 'medico' },
  // Llega tarde
  { titulo: 'Llega tarde: Ana entra 12 por colectivo (no pide reemplazo)', quien: 'ANA', evento: 'tarde', a: '12', motivo: 'transporte' },
  { titulo: 'Llega tarde: Ana entra 12, Beto cubre 10-13 (pasa el hueco)', quien: 'ANA', evento: 'tarde', a: '12', motivo: 'medico', cubren: [{ leg: 'BETO', de: '10', a: '13' }] },
  { titulo: 'Llega tarde: Ana entra 11:30, Beto cubre 10-11:30 (locales: 1 h 30 → paga 1 h)', quien: 'ANA', evento: 'tarde', a: '11:30', motivo: 'medico', cubren: [{ leg: 'BETO', de: '10', a: '11:30' }] },
  // No viene
  { titulo: 'No viene: Ana falta, Caro cubre 10-21 de corrido', quien: 'ANA', evento: 'falta', motivo: 'familiar', cubren: [{ leg: 'CARO', de: '10', a: '21' }] },
  { titulo: 'No viene: Ana falta, Caro cubre 10-14 y 17-21 en dos filas', quien: 'ANA', evento: 'falta', motivo: 'familiar', cubren: [{ leg: 'CARO', de: '10', a: '14' }, { leg: 'CARO', de: '17', a: '21' }] },
  { titulo: 'No viene: Ana falta, Dani (de vacaciones) cubre todo', quien: 'ANA', evento: 'falta', motivo: 'medico', cubren: [{ leg: 'DANI', de: '10', a: '14' }, { leg: 'BETO', de: '22', a: '23' }] },
  { titulo: 'No viene: Caro falta (ese día tiene franco)', quien: 'CARO', evento: 'falta', motivo: 'medico' },
  { titulo: 'Recorte: Ana falta, Caro pone 9-23 (más que el hueco)', quien: 'ANA', evento: 'falta', motivo: 'familiar', cubren: [{ leg: 'CARO', de: '9', a: '23' }] },
  { titulo: 'Recorte: Ana entra 12, Beto pone 15-16 (nada del hueco)', quien: 'ANA', evento: 'tarde', a: '12', motivo: 'medico', cubren: [{ leg: 'BETO', de: '15', a: '16' }] },
  { titulo: 'Recorte: Ana falta, Beto pone 10-18 (trabaja 14-22: se pisa en 17-18)', quien: 'ANA', evento: 'falta', motivo: 'familiar', cubren: [{ leg: 'BETO', de: '10', a: '18' }] },
  // Sale un rato
  { titulo: 'Sale un rato: Ana 11-12 por trámite, Beto cubre', quien: 'ANA', evento: 'rato', a: '11', b: '12', motivo: 'tramite', cubren: [{ leg: 'BETO', de: '11', a: '12' }] },
  { titulo: 'Sale un rato: Ana 13-18 (agarra el corte), Caro cubre 13-14 y 17-18', quien: 'ANA', evento: 'rato', a: '13', b: '18', motivo: 'tramite', cubren: [{ leg: 'CARO', de: '13', a: '14' }, { leg: 'CARO', de: '17', a: '18' }] },
  { titulo: 'Sale un rato: Ana 11-11:30, Beto cubre (30 min en locales)', quien: 'ANA', evento: 'rato', a: '11', b: '11:30', motivo: 'tramite', cubren: [{ leg: 'BETO', de: '11', a: '11:30' }] },
  // Cambia el horario
  { titulo: 'Cambia el horario: Ana hace 12-20 (cambio de franco → se devuelve)', quien: 'ANA', evento: 'cambio', a: '12', b: '20', motivo: 'franco', cubren: [{ leg: 'CARO', de: '10', a: '12' }, { leg: 'BETO', de: '22', a: '23' }] },
  { titulo: 'Cambia el horario: Caro viene su franco 10-18', quien: 'CARO', evento: 'cambio', a: '10', b: '18', motivo: 'franco' },
  { titulo: 'Cambia el horario: Beto pasa a noche 22-6', quien: 'BETO', evento: 'cambio', a: '22', b: '6', motivo: 'franco', cubren: [{ leg: 'CARO', de: '14', a: '22' }] },
  // Horas extra
  { titulo: 'Horas extra: Ana se queda 21-23 (nocturnas)', quien: 'ANA', evento: 'extra', a: '21', b: '23', motivo: 'gente' },
  { titulo: 'Horas extra: Ana se queda 21-23 un sábado', quien: 'ANA', evento: 'extra', a: '21', b: '23', motivo: 'gente', finde: true },
  { titulo: 'Horas extra: Emi (fábrica) 14-15:30', quien: 'EMI', evento: 'extra', a: '14', b: '15:30', motivo: 'gente' },
  { titulo: 'Horas extra: Emi (fábrica) 14-14:20 + Ana 20-21:40 (ya trabaja hasta 21)', quien: 'ANA', evento: 'extra', a: '20', b: '21:40', motivo: 'gente' },
  { titulo: 'Horas extra: Beto 22-1 (pasa la medianoche)', quien: 'BETO', evento: 'extra', a: '22', b: '1', motivo: 'gente' },
]

for (const c of CASOS) {
  const r = evaluar(c)
  console.log(`\n■ ${c.titulo}`)
  console.log(`  tenía: ${tramosTxt(r.plan) || CARGA[c.quien].tipo} · queda: ${r.trabaja ? tramosTxt(r.trabaja) || 'no trabaja' : '—'}${r.hueco.length ? ` · hueco ${tramosTxt(r.hueco)} (${duracionTxt(largo(r.hueco))})${r.mo.descuenta ? ' se descuenta' : ''}` : ''}${r.extraPropia.length ? ` · de más ${tramosTxt(r.extraPropia)}` : ''}`)
  for (const l of r.lineas) console.log(`  · ${l}`)
  if (r.falta.length) console.log(`  ✗ NO DEJA ENVIAR: ${[...new Set(r.falta)].join(' · ')}`)
  if (r.aprobado) console.log(`  ✓ al aprobar la carga horaria queda: ${Object.entries(r.aprobado).map(([k, v]) => `${k} ${v}`).join(' | ')}`)
}
