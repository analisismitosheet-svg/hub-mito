import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Download, Loader2, TriangleAlert } from 'lucide-react'
import { pedirComparativo, type Comparativo as Datos, type Dim, type DimComp, type FilaComp, type PedidoAnalisis } from '@/lib/analisisVentas'
import { Seccion, Variacion, fechaCorta, num, plata, varPct } from './comun'

/**
 * Comparativo año contra año (cuadros COMPARATIVA CANTIDADES / MONTO, por SEMANA / MATERIAL y por PROVEEDOR
 * del Power BI INDONESIA): unidades y $ del período contra el mismo período del año anterior, agrupado por una
 * o dos claves (local, mes, semana, material, proveedor, línea, grupo). Lo calcula el puente con la venta
 * guardada por día (accion 'analisis_comparativo'). Se usa en Análisis ventas y en Locales > Objetivos.
 */

const OPCIONES: [DimComp, string][] = [
  ['local', 'Local'], ['mes', 'Mes'], ['sem', 'Semana'], ['mat', 'Material'], ['prov', 'Proveedor'], ['linea', 'Línea'], ['grupo', 'Grupo'], ['nada', '—'],
]
const titulo = (d: DimComp) => OPCIONES.find((o) => o[0] === d)?.[1] ?? ''

export default function Comparativo({ pedido, etiqueta, color, inicial = ['local', 'mat'] }: {
  pedido: Pick<PedidoAnalisis, 'desde' | 'hasta' | 'filtros' | 'camino'>
  etiqueta?: (d: Dim, cod: string, nom?: string) => string
  color: string
  inicial?: [DimComp, DimComp]
}) {
  const [f1, setF1] = useState<DimComp>(inicial[0])
  const [f2, setF2] = useState<DimComp>(inicial[1])
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const [abiertos, setAbiertos] = useState<Set<string> | null>(null) // null = todos abiertos
  const id = useRef(0)
  const clave = JSON.stringify({ ...pedido, f1, f2 })

  useEffect(() => {
    const yo = ++id.current
    const ctrl = new AbortController()
    setCargando(true)
    const t = setTimeout(() => {
      pedirComparativo({ ...pedido, f1, f2 }, ctrl.signal)
        .then((d) => {
          if (yo !== id.current) return
          if (!('filas' in d)) throw new Error('El Puente SQL no tiene el comparativo todavía: hay que reiniciarlo.')
          setDatos(d); setError(null)
          // mientras el puente baja días que faltan, se vuelve a preguntar
          if (d.faltan.periodo + d.faltan.comparado > 0) setTimeout(() => { if (yo === id.current) setVuelta((v) => v + 1) }, 5000)
        })
        .catch((e: Error) => { if (yo === id.current && e.name !== 'AbortError') setError(e.message) })
        .finally(() => { if (yo === id.current) setCargando(false) })
    }, 350)
    return () => { clearTimeout(t); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, vuelta])

  const nombre = (d: DimComp, cod: string, nom: string) => {
    if (d === 'mes' || d === 'sem') return nom || cod
    if (d === 'nada') return ''
    if (!cod) return '(sin dato)'
    return etiqueta ? etiqueta(d as Dim, cod, nom) : nom ? `${cod} · ${nom}` : cod
  }

  // grupos por la primera clave, con subtotal
  const grupos = useMemo(() => {
    if (!datos) return []
    const m = new Map<string, { k1: string; n1: string; filas: FilaComp[]; t: { unid: number; unidAnt: number; monto: number; montoAnt: number } }>()
    for (const f of datos.filas) {
      let g = m.get(f.k1)
      if (!g) { g = { k1: f.k1, n1: f.n1, filas: [], t: { unid: 0, unidAnt: 0, monto: 0, montoAnt: 0 } }; m.set(f.k1, g) }
      g.filas.push(f)
      g.t.unid += f.unid; g.t.unidAnt += f.unidAnt; g.t.monto += f.monto; g.t.montoAnt += f.montoAnt
    }
    return [...m.values()]
  }, [datos])

  const anioAct = datos ? datos.hasta.slice(0, 4) : ''
  const anioAnt = datos ? datos.comp.hasta.slice(0, 4) : ''
  const conDos = datos?.f2 !== 'nada'

  async function excel() {
    if (!datos) return
    const XLSX = await import('xlsx')
    const filas = datos.filas.map((f) => ({
      [titulo(datos.f1)]: nombre(datos.f1, f.k1, f.n1),
      ...(conDos ? { [titulo(datos.f2)]: nombre(datos.f2, f.k2, f.n2) } : {}),
      [`Unidades ${anioAnt}`]: f.unidAnt, [`Unidades ${anioAct}`]: f.unid, 'Var. unid.': f.unidAnt ? f.unid / f.unidAnt - 1 : '',
      [`$ ${anioAnt}`]: f.montoAnt, [`$ ${anioAct}`]: f.monto, 'Var. $': f.montoAnt ? f.monto / f.montoAnt - 1 : '',
    }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Comparativo')
    XLSX.writeFile(wb, `comparativo-${datos.desde}-al-${datos.hasta}.xlsx`)
  }

  const Celdas = ({ t, fuerte = false }: { t: { unid: number; unidAnt: number; monto: number; montoAnt: number }; fuerte?: boolean }) => (
    <>
      <td className={`px-2 py-1 text-right ${fuerte ? 'font-semibold' : ''} text-sub`}>{num(t.unidAnt)}</td>
      <td className={`px-2 py-1 text-right ${fuerte ? 'font-semibold' : ''} text-ink`}>{num(t.unid)}</td>
      <td className="px-2 py-1 text-right"><Variacion v={varPct(t.unid, t.unidAnt)} /></td>
      <td className={`px-2 py-1 text-right ${fuerte ? 'font-semibold' : ''} text-sub`}>{plata(t.montoAnt)}</td>
      <td className={`px-2 py-1 text-right ${fuerte ? 'font-semibold' : ''} text-ink`}>{plata(t.monto)}</td>
      <td className="px-2 py-1 text-right"><Variacion v={varPct(t.monto, t.montoAnt)} /></td>
    </>
  )

  const abierto = (k: string) => abiertos == null || abiertos.has(k)
  const alternar = (k: string) => setAbiertos((p) => {
    const s = new Set(p ?? grupos.map((g) => g.k1))
    if (s.has(k)) s.delete(k); else s.add(k)
    return s
  })

  return (
    <Seccion
      className="mb-4"
      icono={<ArrowLeftRight size={15} style={{ color }} aria-hidden />}
      titulo="Comparativo año contra año"
      derecha={
        <>
          {cargando && <Loader2 size={14} className="animate-spin text-sub" />}
          <label className="flex items-center gap-1 text-xs text-sub">
            Filas
            <select value={f1} onChange={(e) => { const v = e.target.value as DimComp; setF1(v); if (v === f2) setF2('nada'); setAbiertos(null) }}
              className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
              {OPCIONES.filter((o) => o[0] !== 'nada').map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs text-sub">
            y dentro
            <select value={f2} onChange={(e) => setF2(e.target.value as DimComp)} className="h-8 rounded-lg border border-line bg-surface2 px-2 text-xs text-ink">
              {OPCIONES.filter((o) => o[0] !== f1).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          {conDos && grupos.length > 1 && (
            <button type="button" className="text-xs text-sky-400" onClick={() => setAbiertos((p) => (p && p.size === 0 ? null : new Set()))}>
              {abiertos && abiertos.size === 0 ? 'Abrir todo' : 'Cerrar todo'}
            </button>
          )}
          <button type="button" disabled={!datos} onClick={excel}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line2 bg-surface2 px-2.5 text-xs font-semibold text-ink hover:bg-line disabled:opacity-40">
            <Download size={14} /> Excel
          </button>
        </>
      }
    >
      {error && <div className="mb-2 flex items-center gap-2 text-xs text-red-300"><TriangleAlert size={14} /> {error}</div>}
      {datos && (
        <>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-[820px] text-[12px] tabular-nums [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-[var(--surface-solid)] text-[10px] uppercase tracking-wider text-sub">
                <tr className="border-b border-line">
                  <th className="px-2 py-1.5 text-left">{titulo(datos.f1)}{conDos ? ` › ${titulo(datos.f2)}` : ''}</th>
                  <th className="px-2 py-1.5 text-right">Unid. {anioAnt}</th>
                  <th className="px-2 py-1.5 text-right">Unid. {anioAct}</th>
                  <th className="px-2 py-1.5 text-right">{anioAct.slice(2)} vs {anioAnt.slice(2)}</th>
                  <th className="px-2 py-1.5 text-right">$ {anioAnt}</th>
                  <th className="px-2 py-1.5 text-right">$ {anioAct}</th>
                  <th className="px-2 py-1.5 text-right">{anioAct.slice(2)} vs {anioAnt.slice(2)}</th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((g) => conDos ? (
                  [
                    <tr key={`g${g.k1}`} className="cursor-pointer border-b border-line bg-white/[.03] hover:bg-white/[.06]" onClick={() => alternar(g.k1)}>
                      <td className="px-2 py-1 font-semibold text-ink">{abierto(g.k1) ? '▾' : '▸'} {nombre(datos.f1, g.k1, g.n1)}</td>
                      <Celdas t={g.t} fuerte />
                    </tr>,
                    ...(abierto(g.k1) ? g.filas.map((f) => (
                      <tr key={`${g.k1}|${f.k2}`} className="border-b border-line">
                        <td className="py-1 pl-7 pr-2 text-ink">{nombre(datos.f2, f.k2, f.n2)}</td>
                        <Celdas t={f} />
                      </tr>
                    )) : []),
                  ]
                ) : (
                  <tr key={g.k1} className="border-b border-line">
                    <td className="px-2 py-1 font-semibold text-ink">{nombre(datos.f1, g.k1, g.n1)}</td>
                    <Celdas t={g.t} />
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-[var(--surface-solid)]">
                <tr className="border-t border-line font-bold text-ink">
                  <td className="px-2 py-1.5">Total</td>
                  <Celdas t={datos.total} fuerte />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-sub">
            Del {fechaCorta(datos.desde)} al {fechaCorta(datos.hasta)} contra el {fechaCorta(datos.comp.desde)} al {fechaCorta(datos.comp.hasta)}, con los filtros de la pantalla.
            Mes y semana se cuentan con la fecha llevada a este año, así cada fila junta los dos años.
            {datos.cantidad > datos.filas.length && ` Se ven ${num(datos.filas.length)} de ${num(datos.cantidad)} filas (el Excel trae las mismas).`}
            {datos.faltan.periodo + datos.faltan.comparado > 0 && ' Todavía faltan días en el puente: se completan solos.'}
          </p>
        </>
      )}
    </Seccion>
  )
}
