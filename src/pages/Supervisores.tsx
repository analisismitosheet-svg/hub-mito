import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, TriangleAlert, UserCheck } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import FiltroDesplegable from '@/components/reparto/FiltroDesplegable'
import { Seg, fechaCorta } from '@/components/analisisVentas/comun'
import { coloresUnicos } from '@/lib/coloresUnicos'
import { NO_MINORISTAS, ayerISO, sumarDias, type PedidoSupervisores } from '@/lib/analisisVentas'
import type { OpcionFiltro } from '@/lib/reparto'
import { I, useLegajos, useSupervisores, type Listo } from '@/components/supervisores/datos'
import Vendedores from '@/components/supervisores/Vendedores'
import Zapas, { type ConfigZapas } from '@/components/supervisores/Zapas'
import ArticulosSR from '@/components/supervisores/ArticulosSR'
import Semanas from '@/components/supervisores/Semanas'
import Competencia from '@/components/supervisores/Competencia'

/**
 * Locales > Supervisores (/supervisores, permiso supervisores.view): réplica del Power BI SUPERVISORES.
 * Pestañas (la hoja OBJETIVOS ya está en Locales > Objetivos):
 *   Vendedores     · promos y venta por vendedor, top 5, torta de promos, vendedor › material, total por promo
 *   Zapas Converse · calzado Converse (ID) temporada Continuo, en los locales Indonesia
 * (Zapas CF y CF Vendedores se sacaron el 09/12/2026 a pedido; los componentes siguen y se pueden volver a sumar.)
 *   SR             · artículos que empiezan con SR (u otro comienzo): local › vendedor › SKU (color y talle)
 *   Queen Juana    · competencia de vendedores por unidades del proveedor QUEEN JUANA (QJ)
 *   Stock y venta  · la misma pantalla de Compras > Stock y venta (StockVenta embebido)
 *   Semanas        · venta por semana o por día y por tienda, con filtros propios como Análisis ventas (componente Semanas)
 * Datos: Puente SQL, accion 'supervisores' (puente-sql/sql/supervisores.sql): venta de Dragon por local, vendedor
 * (FVEN = legajo), artículo y promo (PROMDET). Puesto, clasificación y comisión: legajo en RR. HH. (supervisores_legajos).
 */

const StockVenta = lazy(() => import('@/pages/StockVenta'))

type Pestana = 'vendedores' | 'zapas_conv' | 'sr' | 'qj' | 'semanas' | 'stock_venta'
const PESTANAS: [Pestana, string][] = [['vendedores', 'Vendedores'], ['zapas_conv', 'Zapas Converse'], ['sr', 'SR'], ['qj', 'Queen Juana'], ['semanas', 'Semanas'], ['stock_venta', 'Stock y venta']]
const PROV_QJ = 'QJ' // QUEEN JUANA (Fashion Market S.R.L)
const LOCALES_CF = ['CFD', 'CFPO', 'CFR4', 'CFR9', 'CFRA']
// como los filtros de página del PBI: sin depósitos, mayorista, Polo 52 ni MITOSHD / GRALPAZ en las zapas
const FUERA_ZAPAS = [...NO_MINORISTAS, 'MITOSHD', 'GRALPAZ']

type Rapido = 'ayer' | '7' | 'mes' | 'mes_pasado' | ''
const rango = (r: Rapido): [string, string] => {
  const a = ayerISO()
  if (r === 'ayer') return [a, a]
  if (r === '7') return [sumarDias(a, -6), a]
  if (r === 'mes_pasado') {
    const fin = sumarDias(`${a.slice(0, 8)}01`, -1)
    return [`${fin.slice(0, 8)}01`, fin]
  }
  return [`${a.slice(0, 8)}01`, a]
}

const [cTit, cTop, cTorta, cTabla, cMat, cPromo, cLoc, cSem, cVen, cMatZ] = coloresUnicos([
  '#22c55e', '#f59e0b', '#a855f7', '#0ea5e9', '#84cc16', '#ec4899', '#14b8a6', '#6366f1', '#f97316', '#eab308',
])

export default function Supervisores() {
  const [pestana, setPestana] = useState<Pestana>(() => {
    const g = sessionStorage.getItem('sup_pestana') as Pestana
    return PESTANAS.some(([p]) => p === g) ? g : 'vendedores'
  })
  const [rapido, setRapido] = useState<Rapido>('mes')
  const [desde, setDesde] = useState(() => rango('mes')[0])
  const [hasta, setHasta] = useState(() => rango('mes')[1])
  const [locSel, setLocSel] = useState<Set<string>>(new Set())
  const [opciones, setOpciones] = useState<Record<string, OpcionFiltro[]> | null>(null)
  // pestaña SR: comienzo del código de artículo (por defecto SR)
  const [pre, setPre] = useState('SR')
  const [preD, setPreD] = useState('SR')
  useEffect(() => { const t = setTimeout(() => setPreD(pre.trim().toUpperCase()), 600); return () => clearTimeout(t) }, [pre])
  const preOk = /^[A-Z0-9]{1,20}$/.test(preD)
  const legajos = useLegajos()
  useEffect(() => { sessionStorage.setItem('sup_pestana', pestana); setLocSel(new Set()) }, [pestana])

  // código de la temporada «Continuo» (filtro de las zapas en el PBI)
  const tempContinuo = useMemo(() => {
    const o = opciones?.temp?.find((x) => /continuo/i.test(x.nom))
    return o?.cod ?? (opciones ? '2' : null)
  }, [opciones])

  const pedido = useMemo<PedidoSupervisores | null>(() => {
    if (pestana === 'semanas' || pestana === 'stock_venta') return null // estas pestañas piden sus propios datos
    const base = { desde, hasta, opciones: !opciones }
    if (pestana === 'vendedores') return { ...base, nivel: 'mat', web: 'fuera', filtros: { excluir: NO_MINORISTAS } }
    // competencia Queen Juana: sin la web (no tiene vendedor), por artículo
    if (pestana === 'qj') return { ...base, nivel: 'art', web: 'fuera', filtros: { prov: [PROV_QJ], excluir: NO_MINORISTAS } }
    if (pestana === 'sr') return preOk ? { ...base, nivel: 'sku', pre: preD, web: 'local', filtros: { excluir: NO_MINORISTAS } } : null
    if (!tempContinuo) return { ...base, nivel: 'mat', web: 'fuera', filtros: { excluir: NO_MINORISTAS } } // primero las opciones
    const zap = { mat: ['1'], temp: [tempContinuo] }
    return { ...base, nivel: 'art', web: 'local', filtros: { ...zap, prov: ['ID'], excluir: [...FUERA_ZAPAS, ...LOCALES_CF] } }
  }, [pestana, desde, hasta, opciones, tempContinuo, preD, preOk])

  const { datos, calculando, cargando, error, recargar } = useSupervisores(pedido)
  useEffect(() => { if (datos?.opciones && !opciones) setOpciones(datos.opciones as Record<string, OpcionFiltro[]>) }, [datos, opciones])

  const actual = datos

  const localesDe = useMemo(() => [...new Set((actual?.filas ?? []).map((f) => f[I.loc]))].sort(), [actual])
  const filtrados = useMemo<Listo | null>(() => {
    if (!actual) return null
    if (!locSel.size) return actual
    return { ...actual, filas: actual.filas.filter((f) => locSel.has(f[I.loc])) }
  }, [actual, locSel])

  const nombreMat = (cod: string) => {
    if (!cod) return '(sin material)'
    const n = opciones?.mat?.find((o) => o.cod === cod)?.nom
    return n ? `${cod} · ${n}` : cod
  }
  const cfgConv: ConfigZapas = { titulo: 'Zapas Converse', top: 5, exclusivos: [], colores: { top: cTop, loc: cLoc, sem: cSem, mat: cMatZ, ven: cVen } }
  const coloresVen = { top: cTop, torta: cTorta, tabla: cTabla, mat: cMat, promo: cPromo }

  return (
    <Layout>
      <BackButton />
      <header className="mb-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
          <UserCheck size={22} style={{ color: cTit }} aria-hidden /> Supervisores
        </h1>
        <span className="text-xs text-sub/80">Vendedores, promos y zapas · Dragon por el Puente SQL</span>
        {pestana !== 'semanas' && pestana !== 'stock_venta' && (
          <button type="button" onClick={recargar} className="btn-press ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line">
            {cargando || calculando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Actualizar
          </button>
        )}
      </header>

      <div className="mb-3 flex flex-wrap gap-2">
        {PESTANAS.map(([k, t]) => (
          <button key={k} type="button" onClick={() => setPestana(k)}
            className={`btn-press rounded-xl px-3.5 py-2 text-sm font-semibold ${pestana === k ? 'bg-brand-600 text-white' : 'border border-line bg-surface text-ink hover:bg-surface2'}`}>
            {t}
          </button>
        ))}
      </div>

      {pestana === 'semanas' ? <Semanas /> : pestana === 'stock_venta' ? <Suspense fallback={null}><StockVenta embebido /></Suspense> : (<>
      <section className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Seg valor={rapido} onChange={(r) => { if (!r) return; const [a, b] = rango(r); setRapido(r); setDesde(a); setHasta(b) }}
            opciones={[['ayer', 'Ayer'], ['7', 'Últimos 7 días'], ['mes', 'Este mes'], ['mes_pasado', 'Mes pasado']]} />
          <input type="date" value={desde} max={hasta} onChange={(e) => { setRapido(''); setDesde(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
          <span className="text-xs text-sub">a</span>
          <input type="date" value={hasta} max={ayerISO()} onChange={(e) => { setRapido(''); setHasta(e.target.value) }} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
        </div>
        {pestana === 'sr' && (
          <label className="flex flex-col text-[11px] font-semibold uppercase tracking-wider text-sub">
            Artículos que empiezan con
            <input value={pre} onChange={(e) => setPre(e.target.value.toUpperCase())} maxLength={20}
              className={`mt-1 h-9 w-28 rounded-lg border bg-surface2 px-2 text-sm font-semibold normal-case text-ink ${preOk || !pre ? 'border-line' : 'border-red-500'}`} />
          </label>
        )}
        <div className="w-60">
          <FiltroDesplegable titulo="Local" todos="Todos" opciones={localesDe.map((l) => ({ id: l, label: l }))} valor={locSel} onChange={setLocSel} />
        </div>
        {locSel.size > 0 && <button type="button" className="h-9 text-xs text-sky-400" onClick={() => setLocSel(new Set())}>Borrar locales</button>}
      </section>

      {error && <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300"><TriangleAlert size={16} className="mt-0.5 shrink-0" /> {error}</div>}
      {!filtrados && !error && (
        <div className="flex items-center gap-2 p-6 text-sm text-sub"><Loader2 size={16} className="animate-spin" />
          {calculando ? 'Leyendo las ventas de todos los locales con vendedor y promo (la primera vez tarda alrededor de un minuto)…' : 'Calculando…'}
        </div>
      )}
      {filtrados && (
        <>
          {(filtrados.recortado || filtrados.fallidas.length > 0) && (
            <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              {filtrados.recortado && <>Se muestran hasta 93 días: del {fechaCorta(filtrados.desde)} al {fechaCorta(filtrados.hasta)}. </>}
              {filtrados.fallidas.length > 0 && <>No se pudo leer: {filtrados.fallidas.map((f) => f.base).join(', ')}.</>}
            </div>
          )}
          {pestana === 'vendedores' && <Vendedores datos={filtrados} legajos={legajos} nombreMat={nombreMat} colores={coloresVen} />}
          {pestana === 'zapas_conv' && <Zapas datos={filtrados} legajos={legajos} cfg={cfgConv} />}
          {pestana === 'qj' && <Competencia datos={filtrados} legajos={legajos} titulo="Queen Juana" colores={{ barra: cTop, kpi: [cTop, cTabla, cVen, cLoc, cMat] }} />}
          {pestana === 'sr' && <ArticulosSR datos={filtrados} legajos={legajos} pre={preD} colores={{ loc: cLoc, kpi: [cTop, cTabla, cLoc, cVen, cMat] }} />}
          <p className="mb-6 text-[11px] text-sub">
            Del {fechaCorta(filtrados.desde)} al {fechaCorta(filtrados.hasta)} · venta con IVA, devoluciones restando · leído a las{' '}
            {new Date(filtrados.calculado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} (se renueva cada 10 minutos).
            {pestana === 'zapas_conv' && ' Calzado (material 1) de temporada Continuo; la web (punto de venta 39) cuenta como local WEB.'}
            {pestana === 'sr' && ` Artículos cuyo código empieza con ${preD}, sin depósitos ni mayorista.`}
            {pestana === 'qj' && ' Artículos del proveedor QUEEN JUANA (QJ), sin la web (punto de venta 39) ni el punto de venta 1, sin depósitos ni mayorista.'}
            {pestana === 'vendedores' && ' Sin la web (punto de venta 39) ni el punto de venta 1, como el Power BI.'}
          </p>
        </>
      )}
      </>)}
    </Layout>
  )
}
