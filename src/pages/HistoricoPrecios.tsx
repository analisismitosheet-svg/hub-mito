import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, History, LineChart, ListOrdered, Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { FILTROS } from '@/lib/reparto'
import { Seccion, Seg, Variacion, fechaCorta, num, plata } from '@/components/analisisVentas/comun'
import { hoyISO, pedirPrecios, sumarDias, type DimFiltro, type PedidoAnalisis, type Precios } from '@/lib/analisisVentas'

/**
 * Compras > Histórico de precios (/compras/historico-precios, permiso analisis_ventas.view).
 * Replica la página HISTORICO DE PRECIOS del Power BI INDONESIA: cada cambio de precio hecho en Dragon con
 * «Modificación de precios» (base DRAGONFISH_INDOD: MODPRE + MODIPRECDET), con fecha, hora, usuario, lista,
 * precio anterior y nuevo; evolución por semana o mes y resumen por lista.
 * Lo lee el Puente SQL (accion 'historico_precios', sql/historico-precios.sql) desde 2024 y lo guarda 10 minutos.
 */

type Rapido = '30' | '90' | 'anio' | '12m' | ''
const rango = (r: Rapido): [string, string] => {
  const h = hoyISO()
  if (r === '30') return [sumarDias(h, -29), h]
  if (r === 'anio') return [`${h.slice(0, 4)}-01-01`, h]
  if (r === '12m') return [sumarDias(h, -364), h]
  return [sumarDias(h, -89), h]
}
const pct = (v: number | null) => (v == null ? null : v * 100)
const [cCambios, cArts, cSuben, cBajan, cAltas, cQuit, cMed, cUlt, cEvo, cListas, cTabla] = coloresUnicos([
  '#0ea5e9', '#a855f7', '#ef4444', '#22c55e', '#eab308', '#64748b', '#f97316', '#14b8a6', '#6366f1', '#ec4899', '#84cc16',
])

function Grafico({ serie, gran }: { serie: Extract<Precios, { estado: 'listo' }>['serie']; gran: 'sem' | 'mes' }) {
  const [sobre, setSobre] = useState<number | null>(null)
  const W = 900, H = 240, P = { l: 64, r: 44, t: 12, b: 26 }
  const ps = serie.filter((s) => s.ant != null)
  if (ps.length < 1) return <div className="py-10 text-center text-xs text-sub">Sin cambios de precio con precio anterior en el período.</div>
  const mx = Math.max(1, ...ps.flatMap((s) => [s.ant ?? 0, s.nue ?? 0])) * 1.08
  const maxN = Math.max(1, ...serie.map((s) => s.n))
  const paso = (W - P.l - P.r) / Math.max(1, serie.length)
  const x = (i: number) => P.l + (i + 0.5) * paso
  const y = (v: number) => H - P.b - (v / mx) * (H - P.t - P.b)
  const yN = (v: number) => H - P.b - (v / maxN) * (H - P.t - P.b) * 0.45
  const linea = (k: 'ant' | 'nue') => serie.map((s, i) => (s[k] == null ? null : `${x(i)},${y(s[k] as number)}`)).filter(Boolean).join(' ')
  const cada = Math.max(1, Math.ceil(serie.length / 14))
  const s = sobre != null ? serie[sobre] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-60 w-full" preserveAspectRatio="none" onMouseLeave={() => setSobre(null)}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={P.l} x2={W - P.r} y1={y((mx * k) / 4)} y2={y((mx * k) / 4)} stroke="currentColor" className="text-line" />
            <text x={P.l - 6} y={y((mx * k) / 4) + 4} fontSize="10" textAnchor="end" className="fill-sub">{num((mx * k) / 4)}</text>
          </g>
        ))}
        {serie.map((p, i) => (
          <g key={p.desde} onMouseEnter={() => setSobre(i)}>
            <rect x={x(i) - paso / 2} y={P.t} width={paso} height={H - P.t - P.b} fill="transparent" />
            <rect x={x(i) - Math.min(16, paso * 0.5) / 2} y={yN(p.n)} width={Math.min(16, paso * 0.5)} height={H - P.b - yN(p.n)} rx="2" fill="rgba(100,116,139,.35)" />
            {i % cada === 0 && <text x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" className="fill-sub">{gran === 'mes' ? `${p.desde.slice(5, 7)}/${p.desde.slice(2, 4)}` : `${p.desde.slice(8)}/${p.desde.slice(5, 7)}`}</text>}
          </g>
        ))}
        <polyline points={linea('ant')} fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="4 3" pointerEvents="none" />
        <polyline points={linea('nue')} fill="none" stroke={cEvo} strokeWidth="2.4" pointerEvents="none" />
        {serie.map((p, i) => p.nue != null && <circle key={i} cx={x(i)} cy={y(p.nue)} r={sobre === i ? 4 : 2.5} fill={cEvo} pointerEvents="none" />)}
      </svg>
      {s && (
        <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-lg border border-line bg-[var(--surface-solid)] px-3 py-2 text-xs shadow-xl">
          <b className="text-ink">{gran === 'mes' ? `Mes ${s.desde.slice(5, 7)}/${s.desde.slice(0, 4)}` : `Semana del ${fechaCorta(s.desde)}`}</b>
          <div className="text-ink">{num(s.n)} cambios · {num(s.suben)} suben · {num(s.bajan)} bajan · {num(s.altas)} altas · {num(s.quitados ?? 0)} quitados</div>
          {s.ant != null && <div className="text-sub">Promedio anterior {plata(s.ant)} → nuevo {plata(s.nue ?? 0)} · mediana <Variacion v={pct(s.pct)} /></div>}
        </div>
      )}
    </div>
  )
}

export default function HistoricoPrecios() {
  const [rapido, setRapido] = useState<Rapido>('90')
  const [desde, setDesde] = useState(() => rango('90')[0])
  const [hasta, setHasta] = useState(() => rango('90')[1])
  const [gran, setGran] = useState<'sem' | 'mes'>('sem')
  const [listas, setListas] = useState<Set<string>>(new Set())
  const [usuarios, setUsuarios] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimFiltro, Set<string>>>(
    () => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>,
  )
  const [buscar, setBuscar] = useState('')
  const [buscarD, setBuscarD] = useState('')
  const [tipo, setTipo] = useState<'todos' | 'suben' | 'bajan' | 'altas' | 'quitados'>('todos')
  const [top, setTop] = useState(300)
  const [datos, setDatos] = useState<Precios | null>(null)
  const [opciones, setOpciones] = useState<NonNullable<Extract<Precios, { estado: 'listo' }>['opciones']> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [forzar, setForzar] = useState(false)
  const id = useRef(0)

  useEffect(() => { const t = setTimeout(() => setBuscarD(buscar.trim().toUpperCase()), 500); return () => clearTimeout(t) }, [buscar])

  const filtros = useMemo<PedidoAnalisis['filtros']>(() => {
    const f: PedidoAnalisis['filtros'] = {}
    for (const x of FILTROS) if (sel[x.k].size) f[x.k] = [...sel[x.k]]
    return f
  }, [sel])

  const clave = JSON.stringify({ desde, hasta, gran, listas: [...listas], usuarios: [...usuarios], filtros, buscarD, top })
  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirPrecios({ desde, hasta, gran, listas: [...listas], usuarios: [...usuarios], filtros, buscar: buscarD, top, forzar, opciones: !opciones }, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (d.estado !== 'listo' && d.estado !== 'calculando') throw new Error('El Puente SQL no tiene el histórico de precios todavía: hay que reiniciarlo.')
          setError(null); setForzar(false)
          if (d.estado === 'listo') { setDatos(d); if (d.opciones) setOpciones(d.opciones) }
          else { setDatos((p) => p ?? d); setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 3000) }
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 300)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const listo = datos?.estado === 'listo' ? datos : null
  const opcionesDe = (k: DimFiltro) => (opciones?.[k] ?? []).map((o) => ({ id: o.cod, label: o.nom ? `${o.cod} ${o.nom}` : o.cod }))
  const filas = useMemo(() => (listo?.filas ?? []).filter((f) =>
    tipo === 'todos' ? true : tipo === 'altas' ? f.ant <= 0 : tipo === 'quitados' ? f.ant > 0 && f.nue <= 0
      : tipo === 'suben' ? f.ant > 0 && f.nue > f.ant : f.ant > 0 && f.nue > 0 && f.nue < f.ant), [listo, tipo])
  const hayFiltros = FILTROS.some((f) => sel[f.k].size) || listas.size > 0 || usuarios.size > 0 || !!buscar
  const limpiar = () => {
    setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimFiltro, Set<string>>)
    setListas(new Set()); setUsuarios(new Set()); setBuscar(''); setTipo('todos')
  }

  async function excel() {
    if (!listo) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas.map((f) => ({
      Fecha: f.fecha, Hora: f.hora, 'Rige desde': f.vig, 'N° modificación': f.num, Usuario: f.usr, Artículo: f.art, Descripción: f.nom,
      Color: f.col, Talle: f.tal, Lista: f.lista, 'Nombre lista': f.lnom, 'Precio anterior': f.ant, 'Precio nuevo': f.nue,
      Diferencia: f.nue - f.ant, '% aumento': f.ant > 0 ? f.nue / f.ant - 1 : '',
    }))), 'Cambios')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listo.listas.map((l) => ({
      Lista: l.lista, Nombre: l.nom, Cambios: l.n, Artículos: l.arts, 'Mediana % aumento': l.pct ?? '',
    }))), 'Por lista')
    XLSX.writeFile(wb, `historico-precios-${listo.desde}-al-${listo.hasta}.xlsx`)
  }

  const k = listo?.kpis
  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <History size={22} style={{ color: cCambios }} aria-hidden /> Histórico de precios
        </h1>
        <span className="text-xs text-sub/80">Modificaciones de precios hechas en Dragon (base INDOD) · desde {listo ? fechaCorta(listo.desde_min) : '2024'}</span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => { setForzar(true); setVuelta((v) => v + 1) }} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
          <button type="button" disabled={!listo} onClick={excel} className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
      </header>

      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Seg valor={rapido} onChange={(r) => { if (!r) return; const [a, b] = rango(r); setRapido(r); setDesde(a); setHasta(b) }}
            opciones={[['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['anio', 'Este año'], ['12m', 'Últ. 12 meses']]} />
          <input type="date" value={desde} min={listo?.desde_min} max={hasta} onChange={(e) => { setRapido(''); setDesde(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="text-xs text-sub">a</span>
          <input type="date" value={hasta} max={hoyISO()} onChange={(e) => { setRapido(''); setHasta(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <label className="ml-2 flex items-center gap-2 text-xs text-sub">
            Buscar
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Artículo o descripción" className="h-8 w-56 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          </label>
          {hayFiltros && <button type="button" className="text-xs text-sky-400" onClick={limpiar}>Limpiar filtros</button>}
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <FiltroDesplegable titulo="Lista de precios" todos="Todas" valor={listas} onChange={setListas}
            opciones={(listo?.opciones_listas ?? []).map((l) => ({ id: l.cod.toUpperCase(), label: `${l.cod} · ${l.nom} (${num(l.n)})` }))} />
          <FiltroDesplegable titulo="Usuario" todos="Todos" valor={usuarios} onChange={setUsuarios}
            opciones={(listo?.opciones_usuarios ?? []).map((u) => ({ id: u.cod, label: `${u.cod} (${num(u.n)})` }))} />
          {FILTROS.map((f) => (
            <FiltroDesplegable key={f.k} titulo={f.k === 'prov' ? 'Proveedor' : f.titulo} opciones={opcionesDe(f.k)} valor={sel[f.k]}
              onChange={(s) => setSel((p) => ({ ...p, [f.k]: s }))} todos={f.k === 'prov' ? 'Todos' : 'Todas'} />
          ))}
        </div>
      </section>

      {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}</div>}
      {!listo && !error && <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Leyendo las modificaciones de precios…</div>}

      {listo && k && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            {[
              { l: 'Cambios de precio', c: cCambios, v: num(k.cambios), s: `${num(k.mods)} modificaciones` },
              { l: 'Artículos', c: cArts, v: num(k.arts) },
              { l: 'Suben', c: cSuben, v: num(k.suben), t: 'suben' as const },
              { l: 'Bajan', c: cBajan, v: num(k.bajan), t: 'bajan' as const },
              { l: 'Altas (sin precio antes)', c: cAltas, v: num(k.altas), t: 'altas' as const },
              { l: 'Quitados (a $ 0)', c: cQuit, v: num(k.quitados ?? 0), t: 'quitados' as const, s: 'ej. sacar una oferta' },
              { l: 'Aumento (mediana)', c: cMed, v: k.pct_med == null ? '—' : `${(k.pct_med * 100).toLocaleString('es-AR', { maximumFractionDigits: 1, signDisplay: 'always' })} %`, s: 'sin altas ni quitados' },
              { l: 'Última modificación', c: cUlt, v: listo.ultima ? fechaCorta(listo.ultima.fecha) : '—', s: listo.ultima ? `${listo.ultima.hora} · ${listo.ultima.usr} · N° ${listo.ultima.num}` : '' },
            ].map((x) => (
              <button key={x.l} type="button" disabled={!x.t} onClick={() => x.t && setTipo(tipo === x.t ? 'todos' : x.t)}
                className={`rounded-2xl border bg-surface p-3 text-left ${x.t && tipo === x.t ? 'border-lime-500/60' : 'border-line'} ${x.t ? 'hover:bg-white/[.03]' : 'cursor-default'}`}>
                <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: x.c }}>{x.l}</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{x.v}</div>
                {x.s && <div className="text-[11px] text-sub">{x.s}</div>}
              </button>
            ))}
          </div>

          <div className="mb-4 grid gap-4 xl:grid-cols-3">
            <Seccion className="xl:col-span-2" icono={<LineChart size={15} style={{ color: cEvo }} aria-hidden />} titulo="Evolución del precio"
              derecha={<Seg valor={gran} onChange={setGran} opciones={[['sem', 'Semanas'], ['mes', 'Meses']]} />}>
              <div className="mb-1 flex flex-wrap gap-4 text-[11px] text-sub">
                <span><i className="mr-1 inline-block h-[3px] w-3 rounded align-middle" style={{ background: cEvo }} />Precio nuevo (promedio)</span>
                <span><i className="mr-1 inline-block h-[3px] w-3 rounded bg-slate-500 align-middle" />Precio anterior (promedio)</span>
                <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-500/40 align-middle" />Cantidad de cambios</span>
              </div>
              <Grafico serie={listo.serie} gran={gran} />
              <p className="mt-1 text-[11px] text-sub">Promedio de los precios de los cambios de cada {gran === 'mes' ? 'mes' : 'semana'} (sin altas ni quitados). Elegí una lista para que el promedio sea comparable.</p>
            </Seccion>
            <Seccion icono={<ListOrdered size={15} style={{ color: cListas }} aria-hidden />} titulo="Por lista">
              <table className="w-full text-[12px] tabular-nums">
                <thead className="text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line"><th className="px-1.5 py-1 text-left">Lista</th><th className="px-1.5 py-1 text-right">Cambios</th><th className="px-1.5 py-1 text-right">Art.</th><th className="px-1.5 py-1 text-right">Mediana</th></tr>
                </thead>
                <tbody>
                  {listo.listas.map((l) => (
                    <tr key={l.lista} className="cursor-pointer border-b border-line hover:bg-white/[.04]" onClick={() => setListas(new Set([l.lista.toUpperCase()]))}>
                      <td className="px-1.5 py-1 text-ink"><b>{l.lista}</b> <span className="text-sub">{l.nom}</span></td>
                      <td className="px-1.5 py-1 text-right text-ink">{num(l.n)}</td>
                      <td className="px-1.5 py-1 text-right text-sub">{num(l.arts)}</td>
                      <td className="px-1.5 py-1 text-right"><Variacion v={pct(l.pct)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-sub">Tocá una lista para filtrar. Mediana del % de aumento (sin altas ni quitados).</p>
            </Seccion>
          </div>

          <Seccion className="mb-4" icono={<History size={15} style={{ color: cTabla }} aria-hidden />} titulo="Cambios de precio"
            derecha={
              <>
                <Seg valor={tipo} onChange={setTipo} opciones={[['todos', 'Todos'], ['suben', 'Suben'], ['bajan', 'Bajan'], ['altas', 'Altas'], ['quitados', 'Quitados']]} />
                <span className="text-xs text-sub">Mostrar</span>
                <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
                  <option value={300}>300</option><option value={1000}>1000</option><option value={5000}>5000</option>
                </select>
              </>
            }>
            <div className="max-h-[640px] overflow-auto">
              <table className="w-full min-w-[1000px] text-[12.5px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="sticky top-0 bg-[var(--surface-solid)] text-[10px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line">
                    <th className="px-2 py-1.5 text-left">Fecha</th><th className="px-2 py-1.5 text-left">Hora</th><th className="px-2 py-1.5 text-right">N°</th>
                    <th className="px-2 py-1.5 text-left">Usuario</th><th className="px-2 py-1.5 text-left">Artículo</th><th className="px-2 py-1.5 text-left">Lista</th>
                    <th className="px-2 py-1.5 text-right">Anterior</th><th className="px-2 py-1.5 text-right">Nuevo</th><th className="px-2 py-1.5 text-right">Diferencia</th>
                    <th className="px-2 py-1.5 text-right">% aumento</th><th className="px-2 py-1.5 text-left">Rige desde</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, i) => (
                    <tr key={`${f.num}|${f.art}|${f.col}|${f.tal}|${f.lista}|${i}`} className="border-b border-line">
                      <td className="px-2 py-1 text-ink">{fechaCorta(f.fecha)}</td>
                      <td className="px-2 py-1 text-sub">{f.hora}</td>
                      <td className="px-2 py-1 text-right text-sub">{f.num}</td>
                      <td className="px-2 py-1 text-ink">{f.usr}</td>
                      <td className="max-w-[360px] truncate px-2 py-1 text-ink" title={`${f.art} · ${f.nom}`}>
                        <b>{f.art}</b> <span className="text-sub">{f.nom}</span>{(f.col || f.tal) && <span className="text-sub"> · {f.col} {f.tal}</span>}
                      </td>
                      <td className="px-2 py-1 text-sub" title={f.lnom}>{f.lista}</td>
                      <td className="px-2 py-1 text-right text-sub">{f.ant > 0 ? plata(f.ant) : 'alta'}</td>
                      <td className="px-2 py-1 text-right font-semibold text-ink">{plata(f.nue)}</td>
                      <td className={`px-2 py-1 text-right ${f.nue >= f.ant ? 'text-red-300' : 'text-emerald-300'}`}>{f.ant > 0 ? plata(f.nue - f.ant) : ''}</td>
                      <td className="px-2 py-1 text-right">{f.ant > 0 && f.nue > 0 ? <Variacion v={(f.nue / f.ant - 1) * 100} /> : f.ant > 0 ? <span className="text-sub">quitado</span> : ''}</td>
                      <td className="px-2 py-1 text-sub">{f.vig ? fechaCorta(f.vig) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-sub">
              {num(filas.length)} {tipo === 'todos' ? `de ${num(listo.encontrados)} cambios` : 'cambios de los traídos'}, del más nuevo al más viejo.
              Solo renglones donde el precio cambió y modificaciones no anuladas. Leído a las {new Date(listo.leido).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se relee cada 10 minutos o con Actualizar).
            </p>
          </Seccion>
        </>
      )}
    </Layout>
  )
}
