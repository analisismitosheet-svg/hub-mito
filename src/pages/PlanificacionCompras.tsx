import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ClipboardList, Download, Loader2, RefreshCw, Save, TriangleAlert, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { IngresosVuelanContenido } from '@/pages/IngresosVuelan'
import PlanTemporada from '@/pages/PlanTemporada'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { FILTROS } from '@/lib/reparto'
import { nombreBase } from '@/lib/stockValorizado'
import {
  ESTADOS, PARAMS_PLAN, PRIOS, calcular, guardarParamProveedor, leerParamProveedores, pedirPlanificacion, porPrioridad,
  type DatosPlan, type DimPlan, type EstadoPlan, type Fila, type ParamProveedor, type ParamsPlan, type Prioridad,
} from '@/lib/planificacion'

/**
 * Compras > Planificación de compras (/compras/planificacion, permiso analisis_ventas.view).
 * Cobertura, rotación, stock de seguridad, punto de pedido y cantidad sugerida por artículo; quiebres,
 * sobrestock, obsoletos, prioridades, oportunidades y resumen ejecutivo con la inversión. Más «Ingresos que
 * vuelan» y la carga de MOQ / múltiplo / ofertas por proveedor (Dragon no los tiene). Sin lead time (se sacó el
 * 11/12/2026: no le servía a Compras). Filtros de siempre de Dragon arriba: locales (vuelve a pedir la venta y el
 * stock de esos locales al puente), proveedor, material, temporada, año, línea, familia, género y grupo.
 * Modo «Por temporada» (?modo=temporada, src/pages/PlanTemporada.tsx): compra de una temporada con la venta real
 * de la misma temporada del año anterior.
 * Datos: Puente SQL (puente-sql/planificacion.js: Stock valorizado + memoria de Análisis ventas); cálculos en
 * src/lib/planificacion.ts. Maqueta: mockups/compras-planificacion.html. Ver docs/mapa/Planificación de compras.md.
 */

const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const num = (n: number) => nf.format(Math.round(n))
const dec = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 })
const plata = (n: number) => (Math.abs(n) >= 1e6 ? `$ ${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : `$ ${num(n)}`)
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const hora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const cobTxt = (f: Fila) => (f.cob === Infinity ? 'sin venta' : `${num(f.cob)} d · ${dec(f.cob / 7)} sem`)

const [cTitulo, cStock, cCob, cRiesgo, cSobre, cInv, cDatos] = coloresUnicos(['#7c3aed', '#38bdf8', '#2dd4bf', '#f43f5e', '#f59e0b', '#a78bfa', '#94a3b8'])

type Tab = 'datos' | 'tabla' | 'prio' | 'riesgos' | 'resumen' | 'vuelan' | 'prov'
const TABS: [Tab, string][] = [
  ['datos', '1 · Supuestos y datos'], ['tabla', '2 · Análisis'], ['prio', '3 · Priorización'], ['riesgos', '4 · Riesgos y alertas'],
  ['resumen', '5 · Resumen ejecutivo'], ['vuelan', '⚡ Ingresos que vuelan'], ['prov', 'Proveedores: MOQ y ofertas'],
]
const NUMERO: Record<string, string> = {
  rose: 'bg-rose-500/25 text-rose-200', amber: 'bg-amber-500/25 text-amber-200', fuchsia: 'bg-fuchsia-500/25 text-fuchsia-200',
  sky: 'bg-sky-500/25 text-sky-200', slate: 'bg-slate-500/25 text-slate-200',
}
const COLOR_EST: Record<EstadoPlan, string> = { quiebre: '#f43f5e', critico: '#f43f5e', reponer: '#f59e0b', ok: '#10b981', sobre: '#0ea5e9', obsoleto: '#d946ef' }

function Chip({ c, children }: { c: string; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${c}`}>{children}</span>
}
const Supuesto = ({ t = 'supuesto' }: { t?: string }) => <Chip c="border border-dashed border-line2 text-sub">{t}</Chip>

function Caja({ titulo, children, className = '' }: { titulo?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface p-4 ${className}`}>
      {titulo && <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-sub">{titulo}</h2>}
      {children}
    </section>
  )
}

function Detalle({ f, onCerrar }: { f: Fila; onCerrar: () => void }) {
  const sem = f.sem ?? []
  const max = Math.max(1, ...sem)
  const dato = (a: string, b: string) => (
    <div className="rounded-lg bg-surface2 p-2"><p className="text-[10px] text-sub">{a}</p><p className="text-xs font-bold text-ink">{b}</p></div>
  )
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 md:items-center" onClick={onCerrar}>
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] text-sub">{f.art} · {f.prov} {f.provNombre}</p>
            <p className="text-base font-bold text-ink">{f.nombre}</p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded-lg border border-line p-1 text-sub hover:text-ink" aria-label="Cerrar"><X size={16} /></button>
        </div>
        <p className="mt-3 text-[11px] text-sub">Unidades vendidas por semana (12; la última termina ayer)</p>
        <div className="mt-1 flex h-28 items-end gap-1">
          {sem.map((v, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-0.5">
              <span className="text-[9px] text-sub">{num(v)}</span>
              <i className="block w-full rounded-t bg-sky-400/70" style={{ height: `${(Math.max(0, v) / max) * 80}px` }} />
            </div>
          ))}
          {!sem.length && <p className="text-xs text-sub">Sin ventas en 12 semanas.</p>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {dato('Venta diaria', `${dec(f.dEst)} u.`)}
          {dato('Desvío diario', `${dec(f.sd)} u.`)}
          {dato('Cobertura', cobTxt(f))}
          {dato('Stock de seguridad', `${num(f.ss)} u.`)}
          {dato('Punto de pedido', `${num(f.rop)} u.`)}
          {dato('Precio real s/IVA', f.precio ? `$ ${num(f.precio)}` : '—')}
          {dato('Margen bruto', f.margen != null ? `${num(f.margen * 100)} %` : '—')}
          {dato('Capital en stock', plata(f.capital))}
          {dato('Físico / tránsito', `${num(f.fisico)} / ${num(f.transito)}`)}
          {dato('Última venta', f.ult ? fecha(f.ult) : 'desde 2024 no')}
          {dato('ABC (margen)', f.abc)}
          {dato('Puntaje', String(f.score))}
        </div>
        {f.flags.length > 0 && (
          <div className="mt-3 space-y-1 text-[11px]">
            {f.flags.map(([a, b]) => <p key={a}><Chip c="bg-amber-500/20 text-amber-300">⚠ {a}</Chip> <span className="text-sub">{b}</span></p>)}
          </div>
        )}
      </div>
    </div>
  )
}

function BarraPartes({ f }: { f: Fila }) {
  const c = { riesgo: '#f43f5e', margen: '#10b981', venta: '#0ea5e9' }
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface2">
      {(Object.keys(c) as (keyof typeof c)[]).map((k) => <i key={k} title={`${k} ${num(f.partes[k])}`} style={{ width: `${f.partes[k]}%`, background: c[k] }} />)}
    </div>
  )
}

/* ------------------------------ solapa Proveedores ------------------------------ */
function FilaProveedor({ cod, nombre, info, p, onGuardado }: {
  cod: string; nombre: string; info: { arts: number; inv: number; capital: number }; p: ParamProveedor | undefined; onGuardado: (p: ParamProveedor) => void
}) {
  const base: ParamProveedor = p ?? { proveedor: cod, moq: null, multiplo: null, oferta: null, oferta_hasta: null, nota: null }
  const [v, setV] = useState(base)
  const [estado, setEstado] = useState<'' | 'guardando' | 'ok' | string>('')
  const cambiado = JSON.stringify([v.moq, v.multiplo, v.oferta ?? '', v.oferta_hasta ?? '', v.nota ?? '']) !==
    JSON.stringify([base.moq, base.multiplo, base.oferta ?? '', base.oferta_hasta ?? '', base.nota ?? ''])
  const numero = (k: 'moq' | 'multiplo') => (
    <input type="number" min={0} value={v[k] ?? ''} placeholder="—"
      onChange={(e) => setV({ ...v, [k]: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })}
      className="h-7 w-16 rounded-md border border-line bg-surface2 px-1.5 text-right text-xs text-ink" />
  )
  async function guardar() {
    setEstado('guardando')
    try { await guardarParamProveedor(v); setEstado('ok'); onGuardado(v) } catch (e) { setEstado((e as Error).message) }
  }
  return (
    <tr className="text-ink">
      <td className="py-1.5 pr-2"><span className="font-mono text-[10px] text-sub">{cod}</span> {nombre}</td>
      <td className="px-2 text-right tabular-nums">{num(info.arts)}</td>
      <td className="px-2 text-right tabular-nums">{info.inv ? plata(info.inv) : '—'}</td>
      <td className="px-2 text-right tabular-nums">{plata(info.capital)}</td>
      <td className="px-2">{numero('moq')}</td>
      <td className="px-2">{numero('multiplo')}</td>
      <td className="px-2"><input value={v.oferta ?? ''} onChange={(e) => setV({ ...v, oferta: e.target.value })} placeholder="ej. 8 % desde 600 u."
        className="h-7 w-48 rounded-md border border-line bg-surface2 px-1.5 text-xs text-ink" /></td>
      <td className="px-2"><input type="date" value={v.oferta_hasta ?? ''} onChange={(e) => setV({ ...v, oferta_hasta: e.target.value || null })}
        className="h-7 rounded-md border border-line bg-surface2 px-1.5 text-xs text-ink [color-scheme:dark]" /></td>
      <td className="px-2 pr-3">
        <button type="button" disabled={!cambiado || estado === 'guardando'} onClick={guardar}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md bg-violet-500/90 px-2 text-[11px] font-bold text-white disabled:opacity-30">
          {estado === 'guardando' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Guardar
        </button>
        {estado && estado !== 'guardando' && estado !== 'ok' && <span className="ml-1 text-[10px] text-red-400">{estado}</span>}
        {estado === 'ok' && !cambiado && <span className="ml-1 text-[10px] text-emerald-400">✓</span>}
      </td>
    </tr>
  )
}

/* ------------------------------ pantalla ------------------------------ */
export default function PlanificacionCompras() {
  const [modo, setModo] = useState<'continua' | 'temporada'>(new URLSearchParams(window.location.search).get('modo') === 'temporada' ? 'temporada' : 'continua')
  const elegirModo = (m: 'continua' | 'temporada') => {
    setModo(m)
    const u = new URL(window.location.href)
    if (m === 'temporada') u.searchParams.set('modo', 'temporada')
    else u.searchParams.delete('modo')
    window.history.replaceState(null, '', u)
  }
  const selectorModo = (
    <div className="inline-flex overflow-hidden rounded-xl border border-line bg-surface text-xs font-semibold" role="tablist" aria-label="Tipo de planificación">
      {([['continua', 'Reposición continua'], ['temporada', 'Por temporada']] as const).map(([m, t], i) => (
        <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => elegirModo(m)}
          className={`h-8 px-3 ${modo === m ? 'bg-violet-500/15 text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
          {t}
        </button>
      ))}
    </div>
  )
  if (modo === 'temporada') {
    return (
      <Layout>
        <BackButton />
        <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <ClipboardList size={22} style={{ color: cTitulo }} aria-hidden /> Planificación de compras
          </h1>
          {selectorModo}
        </header>
        <PlanTemporada />
      </Layout>
    )
  }
  return <PlanContinua selectorModo={selectorModo} />
}

function PlanContinua({ selectorModo }: { selectorModo: ReactNode }) {
  const inicial = (new URLSearchParams(window.location.search).get('tab') as Tab) || 'tabla'
  const [tab, setTab] = useState<Tab>(TABS.some(([t]) => t === inicial) ? inicial : 'tabla')
  const [datos, setDatos] = useState<DatosPlan | null>(null)
  const [provs, setProvs] = useState<Map<string, ParamProveedor>>(new Map())
  const [params, setParams] = useState<ParamsPlan>(PARAMS_PLAN)
  const [manual, setManual] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const forzar = useRef(false)
  const pedido = useRef(0)
  const [buscar, setBuscar] = useState('')
  const [filtroEst, setFiltroEst] = useState<'todos' | EstadoPlan>('todos')
  const [filtroPrio, setFiltroPrio] = useState<'todas' | Prioridad>('todas')
  const [filtroProv, setFiltroProv] = useState('')
  const [limite, setLimite] = useState(100)
  const [detalle, setDetalle] = useState<Fila | null>(null)
  const [buscarProv, setBuscarProv] = useState('')
  // filtros de siempre de Dragon: los de artículo filtran en el navegador; los locales vuelven a pedir al puente
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [sel, setSel] = useState<Record<DimPlan, Set<string>>>(
    () => Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimPlan, Set<string>>,
  )
  const locClave = [...locSel].sort().join(',')

  useEffect(() => {
    const id = ++pedido.current
    const ctrl = new AbortController()
    setCargando(true)
    const f = forzar.current
    forzar.current = false
    Promise.all([pedirPlanificacion(f, ctrl.signal, locClave ? locClave.split(',') : []), leerParamProveedores()])
      .then(([d, p]) => {
        if (id !== pedido.current) return
        setError(null)
        setProvs(p)
        if (d.estado === 'listo') setDatos(d)
        else setTimeout(() => { if (id === pedido.current) setVuelta((v) => v + 1) }, 5000)
      })
      .catch((e: Error) => { if (id === pedido.current && e.name !== 'AbortError') setError(e.message) })
      .finally(() => { if (id === pedido.current) setCargando(false) })
    return () => ctrl.abort()
  }, [vuelta, locClave])

  // los filtros de artículo mandan en toda la pantalla (KPIs, solapas y Excel): se filtra antes de calcular
  const datosFiltrados = useMemo(() => {
    if (!datos) return null
    const activos = FILTROS.filter((f) => sel[f.k].size)
    if (!activos.length) return datos
    return { ...datos, articulos: datos.articulos.filter((a) => activos.every((f) => sel[f.k].has(a[f.k]))) }
  }, [datos, sel])
  const filas = useMemo(() => (datosFiltrados ? calcular(datosFiltrados, provs, params, manual) : []), [datosFiltrados, provs, params, manual])
  const opcionesDe = useMemo(() => {
    const out = {} as Record<DimPlan, { id: string; label: string }[]>
    for (const { k } of FILTROS) {
      const nom = datos?.nombres[k] ?? (k === 'prov' ? Object.fromEntries((datos?.proveedores ?? []).map((p) => [p.cod, p.nombre])) : {})
      const cods = [...new Set((datos?.articulos ?? []).map((a) => a[k]).filter(Boolean))]
      out[k] = cods.sort((a, b) => (k === 'anio' ? Number(b) - Number(a) : a.localeCompare(b)))
        .map((c) => ({ id: c, label: nom[c] ? `${c} ${nom[c]}` : c }))
    }
    return out
  }, [datos])
  const opcionesLocales = (datos?.locales ?? []).map((l) => ({ id: l.cod, label: `${l.cod} · ${nombreBase(l.base)}` }))
  const hayFiltros = locSel.size > 0 || FILTROS.some((f) => sel[f.k].size > 0)
  const limpiarFiltros = () => { setLocSel(new Set()); setSel(Object.fromEntries(FILTROS.map((f) => [f.k, new Set<string>()])) as Record<DimPlan, Set<string>>); setLimite(100) }

  const k = useMemo(() => {
    const capital = filas.reduce((t, f) => t + f.capital, 0)
    const dCosto = filas.reduce((t, f) => t + f.d * (f.costo ?? 0), 0)
    const riesgo = filas.filter((f) => (f.estado === 'quiebre' || f.estado === 'critico') && f.dEst > 0 && !f.agotadoViejo)
    const sobre = filas.filter((f) => f.estado === 'sobre' || f.estado === 'obsoleto')
    const comprar = filas.filter((f) => f.q > 0)
    return {
      capital, cob: dCosto ? capital / dCosto : 0, nRiesgo: riesgo.length,
      ventaRiesgo: riesgo.reduce((t, f) => t + f.dEst * 30 * (f.precio ?? 0), 0),
      sobreVal: sobre.reduce((t, f) => t + f.capital, 0), inv: comprar.reduce((t, f) => t + (f.inv ?? 0), 0), nComprar: comprar.length,
      sinCostoCompra: comprar.filter((f) => f.costo == null).length,
      flags: filas.reduce((t, f) => t + f.flags.filter(([a]) => a !== 'Agotado hace tiempo').length, 0),
    }
  }, [filas])

  const cuenta = useMemo(() => {
    const c: Partial<Record<EstadoPlan, number>> = {}
    for (const f of filas) c[f.estado] = (c[f.estado] ?? 0) + 1
    return c
  }, [filas])

  const visibles = useMemo(() => {
    const q = buscar.trim().toUpperCase()
    return filas.filter((f) => (filtroEst === 'todos' || f.estado === filtroEst) && (filtroPrio === 'todas' || f.prio === filtroPrio)
      && (!filtroProv || f.prov === filtroProv) && (!q || `${f.art} ${f.nombre} ${f.prov} ${f.provNombre}`.toUpperCase().includes(q)))
  }, [filas, buscar, filtroEst, filtroPrio, filtroProv])

  const porProv = useMemo(() => {
    const m = new Map<string, { arts: number; inv: number; capital: number; u: number; comprar: number; crit: number }>()
    for (const f of filas) {
      const x = m.get(f.prov) ?? { arts: 0, inv: 0, capital: 0, u: 0, comprar: 0, crit: 0 }
      x.arts++; x.capital += f.capital
      if (f.q > 0) { x.inv += f.inv ?? 0; x.u += f.q; x.comprar++ }
      if (f.estado === 'quiebre' || f.estado === 'critico') x.crit++
      m.set(f.prov, x)
    }
    return m
  }, [filas])
  const nombreProv = useMemo(() => new Map((datos?.proveedores ?? []).map((p) => [p.cod, p.nombre])), [datos])

  async function bajarExcel() {
    const XLSX = await import('xlsx')
    const t = visibles.map((f) => ({
      Artículo: f.art, Descripción: f.nombre, Proveedor: `${f.prov} ${f.provNombre}`.trim(), Línea: f.linea, Estado: ESTADOS[f.estado][0], Prioridad: PRIOS[f.prio][0],
      Puntaje: f.score, ABC: f.abc, 'Stock (con tránsito)': f.stock, Tránsito: f.transito, 'Venta 12 sem': f.unid, 'Venta/día': Number(f.dEst.toFixed(2)),
      'Cobertura (días)': f.cob === Infinity ? null : Math.round(f.cob), 'Rotación (x/año)': f.rot == null ? null : Number(f.rot.toFixed(1)),
      Material: f.mat, Temporada: f.temp, Año: f.anio, Grupo: f.grupo, MOQ: f.moq, 'Stock de seguridad': Math.round(f.ss), 'Punto de pedido': Math.round(f.rop),
      'Cantidad sugerida': f.q, 'Inversión ($ costo)': f.inv == null ? null : Math.round(f.inv), Costo: f.costo, 'Precio real s/IVA': f.precio == null ? null : Math.round(f.precio),
      'Margen %': f.margen == null ? null : Math.round(f.margen * 100), 'Capital en stock': Math.round(f.capital), 'Última venta': f.ult,
      Motivo: f.motivo, Acción: f.accion, Alertas: f.flags.map(([a]) => a).join(' · '),
    }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(t), 'Planificación')
    XLSX.writeFile(wb, `planificacion-compras-${datos?.venta_hasta ?? ''}.xlsx`)
  }

  const kpi = (l: string, c: string, v: string, sub: string) => (
    <div className="min-w-[150px] flex-1 rounded-2xl border border-line bg-surface p-3">
      <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: c }}>{l}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-ink">{v}</div>
      <div className="text-[11px] text-sub">{sub}</div>
    </div>
  )
  const campo = (k: keyof ParamsPlan, t: string, min: number) => (
    <label className="flex flex-col gap-1">
      <span className="text-sub">{t}</span>
      <input type="number" min={min} value={params[k]} onChange={(e) => { const v = Number(e.target.value); if (v >= min) setParams((p) => ({ ...p, [k]: v })) }}
        className="h-8 w-24 rounded-lg border border-line bg-surface2 px-2 text-ink" />
    </label>
  )
  const lista = (fs: Fila[], texto: (f: Fila) => string, vacio = 'Nada.') => (
    <div className="space-y-1.5 text-xs">
      {fs.map((f) => (
        <button key={f.art} type="button" onClick={() => setDetalle(f)} className="block w-full rounded-lg bg-surface2 p-2 text-left hover:bg-line">
          <b className="text-ink">{f.nombre}</b> <span className="font-mono text-[10px] text-sub">{f.art}</span>
          <p className="text-sub">{texto(f)}</p>
        </button>
      ))}
      {!fs.length && <p className="text-sub">{vacio}</p>}
    </div>
  )

  /* ------- contenido de cada solapa ------- */
  const comprar = filas.filter((f) => f.q > 0).sort(porPrioridad)
  const sum = (fs: Fila[]) => fs.reduce((t, f) => t + (f.inv ?? 0), 0)
  const p1 = comprar.filter((f) => f.prio === 'P1'), p2 = comprar.filter((f) => f.prio === 'P2'), p3 = comprar.filter((f) => f.prio === 'P3')
  const liq = filas.filter((f) => f.prio === 'LIQ').sort((a, b) => b.capital - a.capital)
  const sobre = filas.filter((f) => f.estado === 'sobre' && f.prio !== 'LIQ').sort((a, b) => b.capital - a.capital)
  const rotos = filas.filter((f) => f.flags.some(([a]) => a === 'Costo mayor al precio'))
  const costoPrecio = filas.filter((f) => f.costoEsPrecio).sort((a, b) => b.unid - a.unid)
  const sinCosto = filas.filter((f) => f.flags.some(([a]) => a === 'Sin costo')).sort((a, b) => b.stock - a.stock)
  const cortadas = filas.filter((f) => f.flags.some(([a]) => a === 'Venta cortada por quiebre'))

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <ClipboardList size={22} style={{ color: cTitulo }} aria-hidden /> Planificación de compras
        </h1>
        {selectorModo}
        {datos && <span className="text-xs text-sub/80">Stock del {hora(datos.stock_en)} · venta del {fecha(datos.venta_desde)} al {fecha(datos.venta_hasta)} (12 semanas)</span>}
        <div className="ml-auto flex gap-2">
          <button type="button" disabled={cargando} onClick={() => { forzar.current = true; setVuelta((v) => v + 1) }}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-60">
            {cargando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar stock
          </button>
          <button type="button" disabled={!datos} onClick={bajarExcel}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </div>
      </header>

      <section className="mb-4 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-sub">Nivel de servicio</span>
            <select value={params.z} onChange={(e) => setParams((p) => ({ ...p, z: Number(e.target.value) }))} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-ink">
              <option value={1.28}>90 % (Z 1,28)</option><option value={1.65}>95 % (Z 1,65)</option><option value={2.05}>98 % (Z 2,05)</option>
            </select>
          </label>
          {campo('cubrir', 'Días a cubrir con la compra', 1)}
          {campo('critico', 'Crítico si cobertura < (días)', 1)}
          {campo('sobre', 'Sobrestock si cobertura > (días)', 30)}
          {campo('obs', 'Obsoleto si sin venta > (días)', 30)}
          {campo('agotado', 'Quiebre activo si vendió hace ≤ (días)', 1)}
          <p className="max-w-md text-[11px] text-sub lg:ml-auto">
            Todo se recalcula al cambiar un parámetro. La compra lleva cada artículo a {params.cubrir} días de venta más el stock de seguridad.
          </p>
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <FiltroDesplegable titulo="Locales" todos="Todos" opciones={opcionesLocales} valor={locSel} onChange={(s) => { setLocSel(s); setManual({}); setLimite(100) }} />
          {FILTROS.map((f) => (
            <FiltroDesplegable key={f.k} titulo={f.k === 'prov' ? 'Proveedor' : f.titulo} opciones={opcionesDe[f.k]} valor={sel[f.k]}
              onChange={(s) => { setSel((p) => ({ ...p, [f.k]: s })); setLimite(100) }} todos={f.k === 'prov' ? 'Todos' : 'Todas'} />
          ))}
        </div>
        {hayFiltros && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-sub">
            {locSel.size > 0 && <span>Venta y stock solo de {locSel.size === 1 ? 'ese local' : `esos ${locSel.size} locales`}{cargando ? ' (calculando…)' : ''}.</span>}
            <span>{num(filas.length)} artículos con los filtros.</span>
            <button type="button" onClick={limpiarFiltros} className="font-semibold text-sky-400 hover:underline">Limpiar filtros</button>
          </p>
        )}
      </section>

      {error && <p className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} /> {error}</p>}
      {!datos && !error && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-surface p-4 text-sm text-sub">
          <Loader2 size={16} className="animate-spin" /> Juntando stock, tránsito, costos y venta de 12 semanas… si el stock valorizado está viejo tarda cerca de un minuto.
        </p>
      )}

      {datos && (
        <>
          {datos.faltan_dias.length > 0 && (
            <p className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
              <TriangleAlert size={14} /> Faltan {datos.faltan_dias.length} días de venta en la memoria del puente: la venta diaria puede quedar baja hasta que se completen.
            </p>
          )}
          <div className="mb-4 flex flex-wrap gap-3">
            {kpi('Stock valorizado (costo)', cStock, plata(k.capital), `${num(filas.filter((f) => f.stock > 0).length)} artículos con stock`)}
            {kpi('Cobertura promedio', cCob, `${num(k.cob)} días`, 'ponderada por costo')}
            {kpi('En riesgo de quiebre', cRiesgo, num(k.nRiesgo), `${plata(k.ventaRiesgo)} de venta/mes en juego`)}
            {kpi('Sobrestock + obsoleto', cSobre, plata(k.sobreVal), `${k.capital ? num((k.sobreVal / k.capital) * 100) : 0} % del stock`)}
            {kpi('Inversión sugerida', cInv, plata(k.inv), `${num(k.nComprar)} artículos a comprar${k.sinCostoCompra ? ` · ${k.sinCostoCompra} sin costo` : ''}`)}
            {kpi('Alertas de datos', cDatos, num(k.flags), 'costo ≈ precio, sin costo, quiebres')}
          </div>

          <div className="mb-3 inline-flex flex-wrap overflow-hidden rounded-xl border border-line bg-surface text-sm" role="tablist">
            {TABS.map(([t, txt], i) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`h-9 px-3 text-xs font-semibold ${tab === t ? 'bg-violet-500/15 text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
                {txt}
              </button>
            ))}
          </div>

          {/* ---------------- 1 · Supuestos y datos ---------------- */}
          {tab === 'datos' && (
            <div className="grid gap-3 lg:grid-cols-2">
              <Caja titulo="De dónde sale cada dato">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-line text-ink">
                    {([
                      ['Stock por artículo', `Stock valorizado: COMB de todas las bases que lee esa pantalla, ${hora(datos.stock_en)}`, 'ok'],
                      ['Mercadería en tránsito', 'COMB.ENTRANSITO (ya sumada al stock)', 'ok'],
                      ['Venta semanal', `Memoria de Análisis ventas: locales + MITO mayorista, sin depósitos (${datos.fuera.join(', ')})`, 'ok'],
                      ['Costo', 'Lista de costo (Stock valorizado / Compra de INDOD)', sinCosto.length ? `faltante en ${num(sinCosto.length)}` : 'ok'],
                      ['Precio', 'Precio real cobrado: monto ÷ unidades de las 12 semanas, sin IVA', 'ok'],
                      ['MOQ / múltiplo', 'No está en Dragon: solapa Proveedores', `cargado en ${[...provs.values()].filter((p) => p.moq != null || p.multiplo != null).length}`],
                      ['Fecha de llegada del tránsito', 'No se usa: el tránsito cuenta como disponible hoy', 'faltante'],
                      ['Ofertas de proveedores', 'Carga manual en la solapa Proveedores', `${[...provs.values()].filter((p) => p.oferta).length} cargadas`],
                      ['Estacionalidad', 'No se usa todavía (venta del mismo período del año pasado)', 'faltante'],
                    ] as [string, string, string][]).map(([a, b, c]) => (
                      <tr key={a}><td className="py-1.5 pr-2 font-semibold">{a}</td><td className="pr-2 text-sub">{b}</td>
                        <td>{c === 'ok' ? <Chip c="bg-emerald-500/15 text-emerald-300">ok</Chip> : <Supuesto t={c} />}</td></tr>
                    ))}
                  </tbody>
                </table>
              </Caja>
              <Caja titulo="Cómo se calcula (hechos calculados)">
                <ul className="space-y-1.5 text-xs text-ink">
                  <li><b>Venta diaria (d)</b> = unidades de 12 semanas ÷ 84. Si las últimas 3 semanas quedaron en 0 por quiebre, se usan solo las semanas con venta.</li>
                  <li><b>Desvío diario</b> = desvío de las ventas semanales ÷ √7.</li>
                  <li><b>Cobertura</b> = stock (con tránsito) ÷ d · <b>Rotación</b> = d × 365 ÷ stock.</li>
                  <li><b>Stock de seguridad</b> = Z × desvío × √días a cubrir ({params.cubrir}) · <b>Punto de pedido</b> = d × días a cubrir + stock de seguridad.</li>
                  <li><b>Cantidad sugerida</b> = d × días a cubrir + stock de seguridad − stock, redondeada al múltiplo y al MOQ.</li>
                  <li><b>Crítico</b>: cobertura menor a {params.critico} días.</li>
                  <li><b>Prioridad</b>: puntaje = riesgo de faltante 45 + margen aportado 35 + venta 20, menos 30 si hay sobrestock. Quiebre y crítico van a P1 si venden 3 u. por mes o más. En 0 sin venta hace más de {params.agotado} días no se sugiere comprar (fin de temporada o discontinuado: confirmar).</li>
                  <li><b>Obsoleto</b>: con stock y sin venta hace más de {params.obs} días (o nunca desde 2024).</li>
                </ul>
                <h3 className="mb-1 mt-3 text-xs font-bold uppercase tracking-wider text-sub">Supuestos</h3>
                <ul className="space-y-1.5 text-xs text-ink">
                  <li>La venta de las últimas 12 semanas representa la de las próximas (sin estacionalidad ni promociones). En diciembre suele quedar corta.</li>
                  <li>Se planifica por artículo (sin color ni talle): la curva se reparte después con la venta por talle.</li>
                  <li>La demanda es la de los locales más el mayorista MITO; el stock es el de todas las bases (depósitos incluidos).</li>
                  <li>El precio es el real cobrado (con descuentos y promos), sin IVA.</li>
                </ul>
              </Caja>
              <Caja titulo="Inconsistencias y faltantes" className="lg:col-span-2">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div><p className="mb-1 text-xs font-bold text-amber-300">Costo ≈ precio de venta ({num(costoPrecio.length)})</p>
                    <p className="mb-1 text-[11px] text-sub">La lista Compra (LISTA0 de INDO) tiene el precio de venta sin IVA, no el costo: margen sin medir e inversión sobreestimada ({plata(costoPrecio.filter((f) => f.q > 0).reduce((t, f) => t + (f.inv ?? 0), 0))} de lo sugerido).</p>
                    {lista(costoPrecio.slice(0, 6), (f) => `Lista Compra $ ${num(f.costo ?? 0)} · cobrado $ ${num(f.precio ?? 0)} sin IVA.`)}</div>
                  <div><p className="mb-1 text-xs font-bold text-amber-300">Costo mayor al precio ({num(rotos.length)})</p>
                    {lista(rotos.slice(0, 8), (f) => `Costo $ ${num(f.costo ?? 0)} · precio real $ ${num(f.precio ?? 0)}: no se sugiere comprar hasta corregirlo.`)}</div>
                  <div><p className="mb-1 text-xs font-bold text-amber-300">Con stock y sin costo ({num(sinCosto.length)})</p>
                    {lista(sinCosto.slice(0, 8), (f) => `${num(f.stock)} u. sin valorizar.`)}</div>
                  <div><p className="mb-1 text-xs font-bold text-amber-300">Venta cortada por quiebre ({num(cortadas.length)})</p>
                    {lista(cortadas.slice(0, 8), (f) => `Vendía ${dec(f.dEst)} u./día; las últimas semanas en 0 son por falta de stock.`)}</div>
                </div>
              </Caja>
            </div>
          )}

          {/* ---------------- 2 · Análisis ---------------- */}
          {tab === 'tabla' && (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <input value={buscar} onChange={(e) => { setBuscar(e.target.value); setLimite(100) }} placeholder="Buscar artículo, descripción o proveedor…"
                  className="h-8 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink md:w-72" />
                <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-line">
                  {(['todos', ...Object.keys(ESTADOS)] as ('todos' | EstadoPlan)[]).filter((e) => e === 'todos' || cuenta[e]).map((e, i) => (
                    <button key={e} type="button" onClick={() => { setFiltroEst(e); setLimite(100) }}
                      className={`h-8 px-2.5 ${filtroEst === e ? 'bg-violet-500/15 font-semibold text-violet-300' : 'text-sub hover:text-ink'} ${i ? 'border-l border-line' : ''}`}>
                      {e === 'todos' ? 'Todos' : ESTADOS[e][0]} <span className="text-sub">{num(e === 'todos' ? filas.length : cuenta[e] ?? 0)}</span>
                    </button>
                  ))}
                </div>
                <select value={filtroPrio} onChange={(e) => { setFiltroPrio(e.target.value as 'todas' | Prioridad); setLimite(100) }} className="h-8 rounded-lg border border-line bg-surface px-2 text-ink">
                  <option value="todas">Todas las prioridades</option>
                  {(Object.keys(PRIOS) as Prioridad[]).map((p) => <option key={p} value={p}>{PRIOS[p][0]}</option>)}
                </select>
                <select value={filtroProv} onChange={(e) => { setFiltroProv(e.target.value); setLimite(100) }} className="h-8 max-w-[220px] rounded-lg border border-line bg-surface px-2 text-ink">
                  <option value="">Todos los proveedores</option>
                  {[...porProv.entries()].sort((a, b) => b[1].capital + b[1].inv - (a[1].capital + a[1].inv)).map(([c]) => <option key={c} value={c}>{c} {nombreProv.get(c) ?? ''}</option>)}
                </select>
                <span className="text-sub">{num(visibles.length)} artículos · {plata(visibles.reduce((t, f) => t + (f.inv ?? 0), 0))} a comprar</span>
              </div>
              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-left text-[10px] uppercase tracking-wide text-sub">
                      <tr className="border-b border-line">
                        <th className="px-3 py-2">SKU · producto</th><th className="px-2 text-right">Stock</th><th className="px-2 text-right">Tránsito</th>
                        <th className="px-2 text-right">Venta/día</th><th className="px-2">Cobertura</th><th className="px-2 text-right">Rotación</th>
                        <th className="px-2 text-right">Stock seg.</th><th className="px-2 text-right">Punto pedido</th>
                        <th className="px-2 text-right">Cant. sugerida</th><th className="px-2 text-right">Inversión</th><th className="px-2">Prioridad</th>
                        <th className="px-2">Motivo</th><th className="px-2 pr-3">Acción recomendada</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {visibles.slice(0, limite).map((f) => {
                        const [en, ec] = ESTADOS[f.estado]
                        const ancho = f.cob === Infinity ? 100 : Math.min(100, (f.cob / params.sobre) * 100)
                        return (
                          <tr key={f.art} className="cursor-pointer text-ink hover:bg-surface2" onClick={() => setDetalle(f)}>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5"><Chip c={ec}>{en}</Chip><span className="font-mono text-[10px] text-sub">{f.art}</span>
                                {f.flags.filter(([a]) => a !== 'Agotado hace tiempo').length > 0 && <Chip c="bg-amber-500/20 text-amber-300">⚠ {f.flags.filter(([a]) => a !== 'Agotado hace tiempo').length}</Chip>}</div>
                              <div className="max-w-[260px] truncate font-semibold">{f.nombre}</div>
                              <div className="text-[10px] text-sub">{f.prov} {f.provNombre} · ABC {f.abc}</div>
                            </td>
                            <td className="px-2 text-right tabular-nums">{num(f.stock)}</td>
                            <td className="px-2 text-right tabular-nums text-sub">{f.transito ? num(f.transito) : '—'}</td>
                            <td className="px-2 text-right tabular-nums">{dec(f.dEst)}</td>
                            <td className="px-2"><div className="whitespace-nowrap">{cobTxt(f)}</div>
                              <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-surface2"><i className="block h-full rounded-full" style={{ width: `${ancho}%`, background: COLOR_EST[f.estado] }} /></div></td>
                            <td className="px-2 text-right tabular-nums">{f.rot == null ? '—' : `${dec(f.rot)}x`}</td>
                            <td className="px-2 text-right tabular-nums">{num(f.ss)}</td>
                            <td className="px-2 text-right tabular-nums">{num(f.rop)}</td>
                            <td className="px-2 text-right" onClick={(e) => e.stopPropagation()}>
                              <input type="number" min={0} value={f.q} onChange={(e) => setManual((m) => ({ ...m, [f.art]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                                className="h-7 w-20 rounded-md border border-line bg-surface2 px-1.5 text-right text-xs text-ink" />
                              <div className="text-[10px] text-sub">{f.moq == null ? <Supuesto t="MOQ faltante" /> : `MOQ ${f.moq}`}</div>
                              {f.redondeo && <div className="text-[10px] text-sub">{f.redondeo}</div>}
                            </td>
                            <td className="px-2 text-right tabular-nums">{f.inv ? plata(f.inv) : f.q > 0 ? 'sin costo' : '—'}</td>
                            <td className="px-2"><Chip c={PRIOS[f.prio][1]}>{PRIOS[f.prio][0]}</Chip><div className="mt-0.5 text-[10px] text-sub">puntaje {f.score}</div></td>
                            <td className="min-w-[240px] max-w-[340px] px-2 py-2 text-sub">{f.motivo}</td>
                            <td className="min-w-[200px] max-w-[300px] px-2 pr-3 font-semibold">{f.accion}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {visibles.length > limite && (
                <button type="button" onClick={() => setLimite((l) => l + 200)} className="mt-2 text-xs font-semibold text-sky-400 hover:underline">
                  Mostrar 200 más ({num(visibles.length - limite)} restantes)
                </button>
              )}
              <p className="mt-2 text-[11px] text-sub">La cantidad sugerida se puede corregir a mano: la inversión y el resumen se recalculan. Tocá una fila para ver el detalle por semana.</p>
            </>
          )}

          {/* ---------------- 3 · Priorización ---------------- */}
          {tab === 'prio' && (
            <div className="grid gap-3 lg:grid-cols-3">
              <Caja titulo={`Orden de compra sugerido (${num(comprar.length)} artículos · ${plata(sum(comprar))})`} className="lg:col-span-2">
                <div className="mb-2 flex flex-wrap gap-3 text-[10px] text-sub">
                  <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-rose-500" />riesgo de faltante</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />margen aportado</span>
                  <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-sky-500" />venta</span>
                </div>
                <div className="space-y-2">
                  {(() => { let acum = 0; return comprar.slice(0, 60).map((f, i) => { acum += f.inv ?? 0; return (
                    <button key={f.art} type="button" onClick={() => setDetalle(f)} className="block w-full rounded-xl bg-surface2 p-3 text-left hover:bg-line">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-base font-bold text-sub">{i + 1}</span><Chip c={PRIOS[f.prio][1]}>{PRIOS[f.prio][0]}</Chip>
                        <b className="text-ink">{f.nombre}</b><span className="font-mono text-[10px] text-sub">{f.art}</span>
                        <span className="ml-auto text-ink">{num(f.q)} u. · <b>{f.inv ? plata(f.inv) : 'sin costo'}</b> <span className="text-sub">(acum. {plata(acum)})</span></span>
                      </div>
                      <div className="mt-2 flex items-center gap-2"><BarraPartes f={f} /><span className="w-8 text-right text-xs font-bold text-ink">{f.score}</span></div>
                      <p className="mt-1 text-[11px] text-sub">{f.motivo}</p>
                    </button>
                  ) }) })()}
                  {comprar.length > 60 && <p className="text-[11px] text-sub">Y {num(comprar.length - 60)} más: están todos en la solapa Análisis filtrando por prioridad.</p>}
                </div>
              </Caja>
              <div className="space-y-3">
                <Caja titulo="Por proveedor">
                  <div className="space-y-1.5 text-xs">
                    {[...porProv.entries()].filter(([, x]) => x.inv > 0).sort((a, b) => b[1].inv - a[1].inv).slice(0, 20).map(([c, x]) => {
                      return (
                        <button key={c} type="button" onClick={() => { setFiltroProv(c); setFiltroPrio('todas'); setFiltroEst('todos'); setTab('tabla') }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg bg-surface2 px-3 py-2 text-left hover:bg-line">
                          <div><b className="text-ink">{c} {nombreProv.get(c) ?? ''}</b>
                            <div className="text-[10px] text-sub">{x.comprar} art. · {num(x.u)} u.{x.crit ? ` · ${x.crit} en quiebre o crítico` : ''}</div></div>
                          <b className="text-ink">{plata(x.inv)}</b>
                        </button>
                      )
                    })}
                  </div>
                </Caja>
                <Caja titulo="Oportunidades de compra">
                  <div className="space-y-2 text-xs">
                    {[...provs.values()].filter((p) => p.oferta).map((p) => {
                      const x = porProv.get(p.proveedor)
                      return (
                        <div key={p.proveedor} className="rounded-lg bg-surface2 p-2">
                          <b className="text-ink">{p.proveedor} {nombreProv.get(p.proveedor) ?? ''}</b>
                          <p className="text-emerald-300">{p.oferta}{p.oferta_hasta ? ` · hasta ${fecha(p.oferta_hasta)}` : ''}</p>
                          <p className="text-sub">{x?.inv ? `Hoy hay ${plata(x.inv)} sugeridos a este proveedor: conviene evaluar la oferta en esa OC.` : 'Sin compra sugerida hoy.'}</p>
                        </div>
                      )
                    })}
                    {comprar.filter((f) => f.redondeo.startsWith('subió al MOQ')).length > 0 && (
                      <p className="rounded-lg bg-surface2 p-2 text-sub">{comprar.filter((f) => f.redondeo.startsWith('subió al MOQ')).length} artículos suben al MOQ: revisar que la cobertura extra se venda.</p>
                    )}
                    {![...provs.values()].some((p) => p.oferta) && <p className="text-sub">Sin ofertas cargadas: se cargan en la solapa Proveedores.</p>}
                  </div>
                </Caja>
              </div>
            </div>
          )}

          {/* ---------------- 4 · Riesgos ---------------- */}
          {tab === 'riesgos' && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Caja titulo={<span className="text-rose-300">Riesgo de quiebre</span>}>
                {lista(filas.filter((f) => (f.estado === 'quiebre' || f.estado === 'critico') && f.dEst > 0 && !f.agotadoViejo).sort((a, b) => b.margenMes - a.margenMes).slice(0, 25),
                  (f) => f.estado === 'quiebre' ? `Ya está en 0. Vendía ${dec(f.dEst)} u./día (${plata(f.dEst * 30 * (f.precio ?? 0))}/mes).`
                    : `Se queda sin stock en ~${num(f.cob)} días (vende ${dec(f.dEst)} u./día).`)}
              </Caja>
              <Caja titulo={<span className="text-amber-300">Sobrestock / baja rotación</span>}>
                {lista(sobre.slice(0, 25), (f) => `${cobTxt(f)} · ${plata(f.capital)} parados.`)}
              </Caja>
              <Caja titulo={<span className="text-fuchsia-300">Obsoletos · liquidar</span>}>
                {lista(liq.slice(0, 25), (f) => `${f.estado === 'obsoleto' ? (f.diasSinVenta == null ? 'Sin venta desde 2024' : `${f.diasSinVenta} días sin vender`) : cobTxt(f)} · ${num(f.stock)} u. · ${plata(f.capital)}.`)}
              </Caja>
              <Caja titulo="Riesgos del análisis">
                <ul className="space-y-2 text-xs text-ink">
                  <li>• <b>MOQ faltante</b>: la cantidad no se redondea; el proveedor puede exigir más y subir la inversión.</li>
                  <li>• <b>Estacionalidad</b>: diciembre vende más que el promedio de 12 semanas; las cantidades pueden quedar cortas en verano y largas en abrigo.</li>
                  <li>• <b>Tránsito sin fecha</b>: cuenta como disponible hoy; si llega tarde, la cobertura real es menor.</li>
                  <li>• <b>Artículo sin color ni talle</b>: un artículo «OK» puede tener talles agotados.</li>
                  <li>• <b>Capital</b>: {plata(k.inv)} sugeridos compiten con la caja de diciembre.</li>
                </ul>
              </Caja>
            </div>
          )}

          {/* ---------------- 5 · Resumen ejecutivo ---------------- */}
          {tab === 'resumen' && (
            <div className="grid gap-3 lg:grid-cols-3">
              <Caja titulo="Acciones más importantes" className="lg:col-span-2">
                <ol className="space-y-2 text-sm">
                  {[
                    ...p1.slice(0, 4).map((f) => ['rose', `Comprar ${num(f.q)} u. de ${f.nombre} (${f.inv ? plata(f.inv) : 'sin costo'})`, f.motivo] as const),
                    ...(p1.length > 4 ? [['rose', `Emitir las otras ${num(p1.length - 4)} OC prioridad 1 (${plata(sum(p1.slice(4)))})`, 'Quiebres y críticos: el faltante llega antes que la mercadería.'] as const] : []),
                    ...(p2.length ? [['amber', `Emitir esta semana ${num(p2.length)} OC prioridad 2 (${plata(sum(p2))})`, 'Están en el punto de pedido o cerca.'] as const] : []),
                    ...(liq.length ? [['fuchsia', `Liquidar ${num(liq.length)} artículos (${plata(liq.reduce((t, f) => t + f.capital, 0))} a costo)`, `Los de más capital: ${liq.slice(0, 3).map((f) => f.nombre).join(', ')}.`] as const] : []),
                    ...(sobre.length ? [['sky', `Frenar compras de ${num(sobre.length)} artículos con sobrestock (${plata(sobre.reduce((t, f) => t + f.capital, 0))})`, `Más de ${params.sobre} días de cobertura: transferir a locales que venden antes de comprar.`] as const] : []),
                    ...(rotos.length || sinCosto.length || costoPrecio.length ? [['slate', `Revisar la lista Compra: ${num(costoPrecio.length)} artículos con el precio de venta como costo, ${num(rotos.length)} con costo mayor al precio y ${num(sinCosto.length)} con stock sin costo`, 'Sin costo real no se puede medir el margen ni la inversión de esos artículos.'] as const] : []),
                  ].slice(0, 10).map(([c, t, s], i) => (
                    <li key={i} className="flex gap-3 rounded-xl bg-surface2 p-3">
                      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${NUMERO[c]}`}>{i + 1}</span>
                      <div><b className="text-ink">{t}</b><p className="text-xs text-sub">{s}</p></div>
                    </li>
                  ))}
                </ol>
              </Caja>
              <Caja titulo="Inversión estimada">
                <div className="space-y-2 text-xs">
                  {([['P1 · hoy', p1, 'text-rose-300'], ['P2 · esta semana', p2, 'text-amber-300'], ['P3 · planificar', p3, 'text-sky-300']] as const).map(([t, fs, c]) => (
                    <div key={t} className="flex items-center justify-between rounded-lg bg-surface2 px-3 py-2"><span className={c}>{t} <span className="text-sub">({num(fs.length)})</span></span><b className="text-ink">{plata(sum(fs))}</b></div>
                  ))}
                  <div className="flex items-center justify-between rounded-lg bg-violet-500/20 px-3 py-2 text-sm"><b className="text-ink">Total</b><b className="text-ink">{plata(sum(comprar))}</b></div>
                  <p className="text-[11px] text-sub">A costo, sin IVA.{k.sinCostoCompra ? ` ${k.sinCostoCompra} artículos a comprar no tienen costo y no suman.` : ''}</p>
                </div>
                <h3 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wider text-sub">Antes de comprar, falta confirmar</h3>
                <ul className="space-y-1.5 text-xs text-ink">
                  {costoPrecio.length > 0 && <li>• Costo real de las marcas cuya lista Compra tiene el precio de venta ({num(costoPrecio.length)} artículos).</li>}
                  {rotos.length > 0 && <li>• Costo de {rotos.slice(0, 2).map((f) => f.nombre).join(' y ')}{rotos.length > 2 ? ` y ${rotos.length - 2} más` : ''}: figura más caro que el precio.</li>}
                  <li>• Fecha de llegada de lo que está en tránsito ({num(filas.reduce((t, f) => t + f.transito, 0))} u.).</li>
                  <li>• Presupuesto de compra de diciembre: define si se compra P3 ahora.</li>
                </ul>
              </Caja>
            </div>
          )}

          {/* ---------------- Proveedores ---------------- */}
          {tab === 'prov' && (
            <Caja titulo="MOQ y ofertas por proveedor">
              <p className="mb-2 text-[11px] text-sub">
                MOQ = unidades mínimas por artículo; múltiplo = caja o curva. Vacío = la cantidad no se redondea.
                Ordenados por inversión sugerida y capital en stock.
              </p>
              <input value={buscarProv} onChange={(e) => setBuscarProv(e.target.value)} placeholder="Buscar proveedor…" className="mb-2 h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-sm text-ink md:w-72" />
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-[10px] uppercase tracking-wide text-sub">
                    <tr className="border-b border-line"><th className="py-1.5 pr-2">Proveedor</th><th className="px-2 text-right">Artículos</th><th className="px-2 text-right">A comprar</th>
                      <th className="px-2 text-right">Capital</th><th className="px-2">MOQ</th><th className="px-2">Múltiplo</th><th className="px-2">Oferta</th><th className="px-2">Hasta</th><th className="px-2" /></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...porProv.entries()]
                      .filter(([c]) => !buscarProv.trim() || `${c} ${nombreProv.get(c) ?? ''}`.toUpperCase().includes(buscarProv.trim().toUpperCase()))
                      .sort((a, b) => b[1].inv - a[1].inv || b[1].capital - a[1].capital).slice(0, 80)
                      .map(([c, x]) => (
                        <FilaProveedor key={`${c}-${provs.get(c)?.updated_at ?? ''}`} cod={c} nombre={nombreProv.get(c) ?? ''} info={x} p={provs.get(c)}
                          onGuardado={(p) => setProvs((m) => { const n = new Map(m); if (p.moq == null && p.multiplo == null && !p.oferta && !p.nota) n.delete(c); else n.set(c, p); return n })} />
                      ))}
                  </tbody>
                </table>
              </div>
            </Caja>
          )}
        </>
      )}

      {tab === 'vuelan' && <div className="mt-1"><IngresosVuelanContenido embebido /></div>}

      {detalle && <Detalle f={detalle} onCerrar={() => setDetalle(null)} />}
    </Layout>
  )
}
