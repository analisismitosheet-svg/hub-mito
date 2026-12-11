import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, FileQuestion, Loader2, PackageMinus, PackagePlus, RefreshCw, Search, Truck } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import MultiselectFiltro from '@/components/MultiselectFiltro'
import { coloresUnicos } from '@/lib/coloresUnicos'
import {
  demora,
  diaLocal,
  fechaCorta,
  horasEntre,
  pedirRemitosLocales,
  unidades,
  type EstadoRemito,
  type RemitosLocales as Datos,
} from '@/lib/remitosLocales'

/**
 * Stock > Remitos entre locales. Cruza el remito de salida del origen (Dragon, tipo 11) con la llegada a la base
 * del destino (MTRANS) y la aceptación del local (MSTOCK). Por defecto el Puente trae solo los remitos con
 * diferencia (consulta liviana); «Ver todo» trae también los que llegaron bien. Ver docs/mapa/Remitos entre locales.md.
 * Maqueta: mockups/stock-control-remitos.html.
 */

type Listo = Extract<Datos, { estado: 'listo' }>
type Solapa = 'rem' | 'loc'

const [cRojo, cAmbar, cRosa, cLima, cVioleta, cVerde, cCeleste] = coloresUnicos(['#ef4444', '#f59e0b', '#ec4899', '#84cc16', '#8b5cf6', '#10b981', '#0ea5e9'])

const ESTADOS: { id: EstadoRemito; texto: string; textoTodo?: string; color: string; icono: typeof Truck; pie: string }[] = [
  { id: 'nollego', texto: 'No llegó a la base', color: cRojo, icono: AlertTriangle, pie: 'salió y el destino no lo ve' },
  { id: 'sin', texto: 'Sin aceptar +2 días', textoTodo: 'En la base, sin aceptar', color: cAmbar, icono: Clock, pie: 'está en la base, el local no lo aceptó' },
  { id: 'falta', texto: 'Faltante', color: cRosa, icono: PackageMinus, pie: 'aceptó menos de lo que salió' },
  { id: 'mas', texto: 'De más', color: cLima, icono: PackagePlus, pie: 'aceptó más de lo que salió' },
  { id: 'huerf', texto: 'Entrada sin salida', color: cVioleta, icono: FileQuestion, pie: 'entró sin remito en el origen' },
  { id: 'ok', texto: 'Llegó bien', color: cVerde, icono: CheckCircle2, pie: 'aceptado y coincide' },
  { id: 'reciente', texto: 'Recién salidos', color: cCeleste, icono: Truck, pie: 'menos de 6 h: la réplica puede no tenerlo' },
]
const ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e])) as Record<EstadoRemito, (typeof ESTADOS)[number]>

const btnChico =
  'btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface2 px-2.5 text-xs font-medium text-ink transition hover:bg-line disabled:opacity-50'

function Badge({ e, todo }: { e: EstadoRemito; todo: boolean }) {
  const d = ESTADO[e]
  return (
    <span className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold" style={{ color: d.color, background: `${d.color}22` }}>
      {todo && d.textoTodo ? d.textoTodo : d.texto}
    </span>
  )
}

function Dif({ d }: { d: number }) {
  if (d === 0) return <span className="text-sub/60">0</span>
  return <b style={{ color: d < 0 ? cRosa : cLima }}>{d > 0 ? `+${d}` : d}</b>
}

export default function RemitosLocales() {
  const [periodo, setPeriodo] = useState<number | null>(15)
  const [desde, setDesde] = useState(diaLocal(-15))
  const [hasta, setHasta] = useState(diaLocal(0))
  const [todo, setTodo] = useState(false)
  const [datos, setDatos] = useState<Listo | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Filtros de selección múltiple: conjunto vacío = todos
  const [estados, setEstados] = useState<Set<string>>(new Set())
  const [solapa, setSolapa] = useState<Solapa>('rem')
  const [origs, setOrigs] = useState<Set<string>>(new Set())
  const [dests, setDests] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<string | null>(null)
  const pedido = useRef(0)

  const cargar = useCallback(async (forzar = false) => {
    const yo = ++pedido.current
    setCargando(true)
    setError(null)
    try {
      for (let i = 0; i < 60; i++) {
        const r = await pedirRemitosLocales({ desde, hasta, todo, forzar: forzar && i === 0 })
        if (yo !== pedido.current) return
        if (r.estado === 'listo') {
          setDatos(r)
          return
        }
        await new Promise((ok) => setTimeout(ok, 4000))
        if (yo !== pedido.current) return
      }
      setError('El Puente SQL sigue calculando: probá de nuevo en un rato.')
    } catch (e) {
      if (yo === pedido.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (yo === pedido.current) setCargando(false)
    }
  }, [desde, hasta, todo])

  useEffect(() => {
    void cargar()
  }, [cargar])

  useEffect(() => {
    if (!todo && (estados.has('ok') || estados.has('reciente'))) {
      const n = new Set(estados)
      n.delete('ok')
      n.delete('reciente')
      setEstados(n)
    }
  }, [todo, estados])

  /** Tocar una tarjeta suma o saca ese estado del filtro (se pueden elegir varias). */
  const tocarEstado = (id: EstadoRemito) => {
    const n = new Set(estados)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setEstados(n)
  }

  const elegirPeriodo = (n: number) => {
    setPeriodo(n)
    setDesde(diaLocal(-n))
    setHasta(diaLocal(0))
  }
  const elegirFecha = (cual: 'desde' | 'hasta', v: string) => {
    if (!v) return
    setPeriodo(null)
    let d = cual === 'desde' ? v : desde
    let h = cual === 'hasta' ? v : hasta
    if (d > h) (cual === 'desde' ? (h = d) : (d = h))
    setDesde(d)
    setHasta(h)
  }

  const nombre = useCallback((c: string) => datos?.locales[c] ?? c, [datos])
  const ahora = new Date()

  // origen / destino / búsqueda (sin el filtro de estado: las tarjetas cuentan sobre esto)
  const base = useMemo(() => {
    const t = q.trim().toUpperCase()
    return (datos?.remitos ?? []).filter(
      (r) =>
        (!origs.size || origs.has(r.orig)) &&
        (!dests.size || dests.has(r.dest)) &&
        (!t || r.rem.toUpperCase().includes(t) || r.lineas.some((l) => l.art.toUpperCase().includes(t))),
    )
  }, [datos, origs, dests, q])
  const lista = useMemo(() => (!estados.size ? base : base.filter((r) => estados.has(r.estado))), [base, estados])

  const codigos = useMemo(() => Object.keys(datos?.locales ?? {}).sort((a, b) => nombre(a).localeCompare(nombre(b))), [datos, nombre])
  const opcionesLocal = useMemo(() => codigos.map((c) => ({ id: c, label: nombre(c) })), [codigos, nombre])

  const estadosVisibles = ESTADOS.filter((e) => todo || (e.id !== 'ok' && e.id !== 'reciente'))
  const opcionesEstado = estadosVisibles.map((e) => ({ id: e.id, label: todo && e.textoTodo ? e.textoTodo : e.texto }))
  const tarjetas = estadosVisibles.map((e) => {
    const rs = base.filter((r) => r.estado === e.id)
    let pie = e.pie
    if (e.id === 'nollego') pie = `${rs.reduce((t, r) => t + unidades(r, 'env'), 0)} u. que el destino no ve`
    if (e.id === 'falta') pie = `${rs.reduce((t, r) => t + r.lineas.reduce((x, l) => x + Math.max(0, l.env - l.rec), 0), 0)} u. faltan`
    if (e.id === 'mas') pie = `${rs.reduce((t, r) => t + r.lineas.reduce((x, l) => x + Math.max(0, l.rec - l.env), 0), 0)} u. de más`
    return { ...e, n: rs.length, pie }
  })

  const porLocal = useMemo(() => {
    const g = new Map<string, { n: number; no: number; dif: number; sin: number; f: number; m: number; ok: number }>()
    for (const r of lista) {
      const x = g.get(r.dest) ?? { n: 0, no: 0, dif: 0, sin: 0, f: 0, m: 0, ok: 0 }
      x.n++
      if (r.estado === 'nollego') x.no++
      else if (r.estado === 'sin') x.sin++
      else if (r.estado === 'falta' || r.estado === 'mas' || r.estado === 'huerf') x.dif++
      else if (r.estado === 'ok') x.ok++
      if (r.acept) for (const l of r.lineas) { x.f += Math.max(0, l.env - l.rec); x.m += Math.max(0, l.rec - l.env) }
      g.set(r.dest, x)
    }
    return [...g.entries()].sort((a, b) => b[1].no * 100 + b[1].dif + b[1].sin - (a[1].no * 100 + a[1].dif + a[1].sin))
  }, [lista])

  const viejo = (c: string) => {
    const u = datos?.ultima[c]
    return u ? horasEntre(`${u}T00:00:00`, ahora) > 48 : false
  }

  const th = (t: string, der?: boolean) => (
    <th className={`px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-sub ${der ? 'text-right' : 'text-left'}`}>{t}</th>
  )
  const paso = (iso: string | null, malo?: string) =>
    iso ? (
      <span className="text-ink">
        <span style={{ color: cVerde }}>✓</span> {fechaCorta(iso)}
      </span>
    ) : malo ? (
      <b style={{ color: cRojo }}>✕ {malo}</b>
    ) : (
      <span className="text-sub/60">○ pendiente</span>
    )

  const basesConError = datos?.bases.filter((b) => !b.ok) ?? []

  return (
    <Layout>
      <BackButton />
      <header className="mb-3 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <Truck size={22} style={{ color: cCeleste }} aria-hidden /> Remitos entre locales
        </h1>
        {datos && (
          <span className="rounded-full border border-line bg-surface2 px-2 py-0.5 text-[11px] text-sub">
            {new Date(datos.en).toLocaleString('es-AR', { hour12: false })}
          </span>
        )}
        <div className="ml-auto">
          <button onClick={() => void cargar(true)} disabled={cargando} className={btnChico} type="button">
            <RefreshCw size={13} className={cargando ? 'animate-spin' : ''} aria-hidden /> Actualizar
          </button>
        </div>
      </header>
      <p className="mb-3 text-xs text-sub">
        Remito de salida del origen contra la llegada a la base del local destino y su aceptación.
        {todo ? ' Se ven todos los remitos.' : ' Solo los remitos con diferencia: los que llegaron bien se ven con «Ver todo».'}
      </p>

      {/* Filtros */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-0.5 rounded-xl border border-line bg-surface p-0.5">
          {[7, 15, 30].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => elegirPeriodo(n)}
              className={`btn-press h-9 rounded-lg px-3 text-xs font-medium transition ${periodo === n ? 'bg-surface2 text-ink' : 'text-sub hover:text-ink'}`}
            >
              {n} días
            </button>
          ))}
        </div>
        <label className={`flex h-10 items-center gap-1.5 rounded-xl border bg-surface px-2 text-xs text-sub ${periodo == null ? 'border-ink/40' : 'border-line'}`}>
          Desde
          <input type="date" value={desde} max={diaLocal(0)} onChange={(e) => elegirFecha('desde', e.target.value)} className="bg-transparent text-ink" />
          Hasta
          <input type="date" value={hasta} max={diaLocal(0)} onChange={(e) => elegirFecha('hasta', e.target.value)} className="bg-transparent text-ink" />
        </label>
        <MultiselectFiltro label="Origen" opciones={opcionesLocal} seleccionadas={origs} onChange={setOrigs} />
        <MultiselectFiltro label="Destino" opciones={opcionesLocal} seleccionadas={dests} onChange={setDests} />
        <MultiselectFiltro label="Estado" opciones={opcionesEstado} seleccionadas={estados} onChange={setEstados} />
        <label className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-ink" title="Trae también los remitos que llegaron bien: la consulta es más pesada">
          <input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} /> Ver todo <span className="text-sub/70">(más lento)</span>
        </label>
        <div className="relative min-w-[12rem] max-w-xs flex-1">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar remito o artículo…" className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-sub/60" />
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-brand-600/30 bg-brand-600/10 p-3 text-sm text-brand-400">{error}</p>
      )}
      {basesConError.length > 0 && (
        <p className="mb-3 rounded-xl border border-line bg-surface p-3 text-xs text-sub">
          No se pudieron leer: {basesConError.map((b) => `${b.base} (${b.error})`).join(' · ')}. Sus remitos pueden faltar.
        </p>
      )}
      {cargando && !datos && (
        <p className="flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Leyendo los remitos de todos los locales…
        </p>
      )}

      {datos && (
        <div className={`space-y-3 pb-6 ${cargando ? 'opacity-60' : ''}`}>
          {/* Tarjetas = filtro de estado */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <button type="button" onClick={() => setEstados(new Set())} className={`rounded-2xl border bg-surface p-3 text-left ${!estados.size ? 'border-ink/40' : 'border-line'}`}>
              <p className="text-xs text-sub">{todo ? 'Remitos' : 'Con diferencia'}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-ink">{base.length}</p>
              <p className="text-[11px] text-sub/70">{todo ? `de ${datos.total} en el período` : `${datos.ok} llegaron bien (no se muestran)`}</p>
            </button>
            {tarjetas.map((t) => (
              <button key={t.id} type="button" onClick={() => tocarEstado(t.id)} aria-pressed={estados.has(t.id)} className={`rounded-2xl border bg-surface p-3 text-left ${estados.has(t.id) ? 'border-ink/40' : 'border-line'}`}>
                <p className="flex items-center gap-1.5 text-xs text-sub">
                  <t.icono size={14} style={{ color: t.color }} aria-hidden /> {todo && t.textoTodo ? t.textoTodo : t.texto}
                </p>
                <p className="mt-1 font-display text-2xl font-semibold" style={{ color: t.n ? t.color : undefined }}>{t.n}</p>
                <p className="text-[11px] text-sub/70">{t.pie}</p>
              </button>
            ))}
          </div>

          <div className="flex gap-1 rounded-xl border border-line bg-surface p-1 sm:inline-flex">
            {([['rem', 'Por remito'], ['loc', 'Por local destino']] as const).map(([id, t]) => (
              <button key={id} type="button" onClick={() => setSolapa(id)} className={`btn-press h-9 flex-1 rounded-lg px-4 text-sm font-medium transition sm:flex-none ${solapa === id ? 'bg-surface2 text-ink' : 'text-sub hover:text-ink'}`}>
                {t}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            {solapa === 'rem' ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line">
                    {th('Remito')}{th('Origen → Destino')}{th('Salió')}{th('Llegó a la base')}{th('Aceptado')}
                    {th('Enviadas', true)}{th('Recibidas', true)}{th('Dif.', true)}{th('Espera', true)}{th('Estado')}
                  </tr>
                </thead>
                <tbody>
                  {lista.slice(0, 500).map((r) => {
                    const id = `${r.orig}|${r.dest}|${r.rem}`
                    const env = unidades(r, 'env'), rec = unidades(r, 'rec')
                    const h = r.salida ? horasEntre(r.salida, r.acept ?? ahora) : null
                    return (
                      <Fragment key={id}>
                        <tr onClick={() => setAbierto(abierto === id ? null : id)} className={`cursor-pointer border-t border-line hover:bg-surface2 ${abierto === id ? 'bg-surface2' : ''}`} style={r.estado === 'nollego' ? { background: `${cRojo}12` } : undefined}>
                          <td className="px-3 py-2 font-mono text-xs text-ink">
                            <ChevronDown size={12} className={`mr-1 inline transition ${abierto === id ? 'rotate-180' : ''}`} aria-hidden />{r.rem}
                          </td>
                          <td className="px-3 py-2 text-xs font-medium text-ink">{nombre(r.orig)} <span className="text-sub">→</span> {nombre(r.dest)}</td>
                          <td className="px-3 py-2 text-xs">{paso(r.salida, 'No figura emitido')}</td>
                          <td className="px-3 py-2 text-xs">{paso(r.base, r.estado === 'nollego' ? 'No está en la base' : undefined)}</td>
                          <td className="px-3 py-2 text-xs">
                            {r.acept ? <>{paso(r.acept)}<br /><span className="text-[10px] text-sub">{r.usr}</span></> : r.estado === 'nollego' ? <span className="text-sub/60">—</span> : paso(null)}
                          </td>
                          <td className="px-3 py-2 text-right text-ink">{r.salida ? env : '—'}</td>
                          <td className="px-3 py-2 text-right text-ink">{r.acept ? rec : '—'}</td>
                          <td className="px-3 py-2 text-right">{r.acept && r.salida ? <Dif d={rec - env} /> : '—'}</td>
                          <td className="px-3 py-2 text-right text-xs text-sub">{h == null ? '—' : `${demora(h)}${r.acept ? '' : ' esperando'}`}</td>
                          <td className="px-3 py-2"><Badge e={r.estado} todo={todo} /></td>
                        </tr>
                        {abierto === id && (
                          <tr className="bg-surface2">
                            <td colSpan={10} className="px-3 pb-3">
                              {r.estado === 'nollego' && (
                                <p className="mb-2 rounded-lg p-2 text-xs text-ink" style={{ background: `${cRojo}22` }}>
                                  <b>Salió de {nombre(r.orig)} el {fechaCorta(r.salida)} y no está en la base de {nombre(r.dest)}.</b> El local no lo ve para
                                  aceptar, así que esa mercadería no le suma stock aunque esté físicamente.
                                  {datos.ultima[r.dest] && <> La última transferencia que entró a su base es del {datos.ultima[r.dest].split('-').reverse().join('/')}{viejo(r.dest) ? ': puede estar cortada la sincronización del local.' : '.'}</>}
                                </p>
                              )}
                              <table className="w-full text-xs">
                                <thead className="text-[10px] uppercase text-sub">
                                  <tr>
                                    <th className="px-2 py-1 text-left">Artículo</th><th className="px-2 py-1 text-left">Color</th><th className="px-2 py-1 text-left">Talle</th>
                                    <th className="px-2 py-1 text-right">Salió</th><th className="px-2 py-1 text-right">Llegó</th><th className="px-2 py-1 text-right">Dif.</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {r.lineas.map((l) => {
                                    const d = l.rec - l.env
                                    return (
                                      <tr key={`${l.art}|${l.col}|${l.tal}`} className="border-t border-line" style={r.acept && d ? { background: `${d < 0 ? cRosa : cLima}18` } : undefined}>
                                        <td className="px-2 py-1 font-mono text-ink">{l.art}</td><td className="px-2 py-1 text-ink">{l.col}</td><td className="px-2 py-1 font-semibold text-ink">{l.tal}</td>
                                        <td className="px-2 py-1 text-right text-ink">{l.env || '—'}</td>
                                        <td className="px-2 py-1 text-right text-ink">{r.acept ? l.rec : '—'}</td>
                                        <td className="px-2 py-1 text-right">{r.acept ? <Dif d={d} /> : '—'}</td>
                                      </tr>
                                    )
                                  })}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {!lista.length && (
                    <tr><td colSpan={10} className="px-3 py-8 text-center text-sm text-sub">Nada con estos filtros</td></tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line">
                    {th('Local destino')}{th(todo ? 'Remitos' : 'Con diferencia', true)}{th('No llegaron a la base', true)}{th('Última que entró a la base')}
                    {th('Faltante / de más / sin salida', true)}{th('Sin aceptar', true)}{th('U. faltantes', true)}{th('U. de más', true)}
                    {todo && th('Llegó bien', true)}
                  </tr>
                </thead>
                <tbody>
                  {porLocal.map(([c, x]) => (
                    <tr key={c} className="border-t border-line">
                      <td className="px-3 py-2 font-medium text-ink">{nombre(c)}</td>
                      <td className="px-3 py-2 text-right text-ink">{x.n}</td>
                      <td className="px-3 py-2 text-right font-semibold" style={{ color: x.no ? cRojo : undefined }}>{x.no}</td>
                      <td className="px-3 py-2 text-xs" style={viejo(c) ? { color: cRojo, fontWeight: 600 } : undefined}>
                        {datos.ultima[c] ? datos.ultima[c].split('-').reverse().join('/') : '—'}{viejo(c) ? ' ⚠' : ''}
                      </td>
                      <td className="px-3 py-2 text-right" style={{ color: x.dif ? cRosa : undefined }}>{x.dif}</td>
                      <td className="px-3 py-2 text-right" style={{ color: x.sin ? cAmbar : undefined }}>{x.sin}</td>
                      <td className="px-3 py-2 text-right" style={{ color: x.f ? cRosa : undefined }}>{x.f}</td>
                      <td className="px-3 py-2 text-right" style={{ color: x.m ? cLima : undefined }}>{x.m}</td>
                      {todo && <td className="px-3 py-2 text-right" style={{ color: cVerde }}>{x.ok}</td>}
                    </tr>
                  ))}
                  {!porLocal.length && (
                    <tr><td colSpan={9} className="px-3 py-8 text-center text-sm text-sub">Nada con estos filtros</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          {lista.length > 500 && solapa === 'rem' && <p className="text-xs text-sub">Se muestran los primeros 500 de {lista.length}: filtrá por local o estado.</p>}
        </div>
      )}
    </Layout>
  )
}
