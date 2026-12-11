import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, ClipboardCheck, Loader2, RefreshCw, Search, X } from 'lucide-react'
import Layout from '@/components/Layout'
import BackButton from '@/components/BackButton'
import AvisosCelular from '@/components/AvisosCelular'
import { compararTalles } from '@/lib/ordenPiso'
import GrillaDesglose from '@/components/control/GrillaDesglose'
import DesgloseChips from '@/components/control/DesgloseChips'
import GrillaConteo, { ejesArticulo } from '@/components/control/GrillaConteo'
import { useAuth } from '@/context/AuthContext'
import {
  claveLinea,
  estadoLinea,
  fechaHora,
  esExtra,
  esSinColor,
  esSinTalle,
  guardarExtras,
  guardarLinea,
  lineasControl,
  listarControles,
  MOTIVOS_DIFERENCIA,
  n0,
  nombreTalle,
  terminarControl,
  type ControlResumen,
  type Desglose,
  type ExtraConteo,
  type LineaControl,
  difPorArticulo,
} from '@/lib/controlFisico'

type Pestana = 'pendientes' | 'en_curso' | 'hechos'
type FiltroLinea = 'faltan' | 'listos' | 'desglosar' | 'dif' | 'todos'

/**
 * Depósito → Control físico (27/11/2026), pensado para el celular.
 * Lista las facturas con picking hecho («LISTO PARA CONTROLAR»); el operario
 * cuenta cada renglón y desglosa en color × talle los que vienen 00 / U.
 * Lo hace cualquiera con rol deposito (o legajo de Depósito Indo) y el admin.
 */
export default function ControlFisico() {
  const { veMiRepoDeposito, isAdmin, soloPiso, esLegajo } = useAuth()
  const puedeContar = veMiRepoDeposito || isAdmin
  const [params, setParams] = useSearchParams()
  const factura = params.get('f')

  const [controles, setControles] = useState<ControlResumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pestana, setPestana] = useState<Pestana>('pendientes')

  const cargar = useCallback(async () => {
    try {
      setError(null)
      setControles(await listarControles())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => { void cargar() }, [cargar])

  const elegido = controles?.find((c) => c.factura_clave === factura) ?? null

  if (factura) {
    return (
      <Layout>
        <DetalleFactura
          factura={factura}
          resumen={elegido}
          puedeContar={puedeContar}
          onVolver={() => { setParams({}); void cargar() }}
          onCambio={() => void cargar()}
        />
      </Layout>
    )
  }

  const grupos: Record<Pestana, ControlResumen[]> = {
    pendientes: (controles ?? []).filter((c) => c.estado === 'pendiente'),
    en_curso: (controles ?? []).filter((c) => c.estado === 'en_curso'),
    hechos: (controles ?? []).filter((c) => c.estado === 'terminado'),
  }
  const lista = grupos[pestana]

  return (
    <Layout>
      {soloPiso ? (
        // Las cuentas de legajo no tienen menú: vuelven a su Mi repo
        <Link to="/mayorista/mi-repo" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-sub hover:text-ink">
          <ArrowLeft size={15} aria-hidden /> Mi repo
        </Link>
      ) : (
        <BackButton />
      )}
      <div className="mb-3 flex items-center gap-3">
        <div className="rounded-xl border p-2.5" style={{ color: '#0d9488', backgroundColor: '#0d948824', borderColor: '#0d948840' }}>
          <ClipboardCheck size={24} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl font-bold text-ink sm:text-2xl">Control físico</h1>
          <p className="truncate text-sm text-sub">Facturas con picking hecho, para contar en el depósito</p>
        </div>
        <button type="button" onClick={() => void cargar()} className="rounded-xl border border-line p-2 text-sub hover:text-ink" aria-label="Actualizar">
          <RefreshCw size={16} aria-hidden />
        </button>
      </div>
      {puedeContar && <AvisosCelular texto="Activá los avisos para enterarte cuando terminan un control físico, aunque el celular esté bloqueado." />}
      {/* Precios de compra: no para los legajos del piso */}
      {!esLegajo && (
        <Link to="/deposito/controles-fisicos" className="mb-3 inline-block text-sm font-semibold text-orange-400 hover:underline">
          Ver todos los controles con detalle y precios →
        </Link>
      )}

      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {([['pendientes', 'Pendientes'], ['en_curso', 'En curso'], ['hechos', 'Hechos']] as const).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setPestana(k)}
            className={`rounded-xl border px-2 py-2 text-sm font-bold ${pestana === k ? 'border-orange-600 bg-orange-600 text-white' : 'border-line bg-surface2 text-sub'}`}>
            {t} · {grupos[k].length}
          </button>
        ))}
      </div>

      {error && <div className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-500">{error}</div>}
      {!controles && !error && (
        <div className="flex items-center gap-2 text-sm text-sub"><Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…</div>
      )}
      {controles && !lista.length && (
        <div className="rounded-xl border border-line bg-surface px-4 py-8 text-center text-sm text-sub">
          {pestana === 'pendientes' ? 'No hay facturas para controlar. Aparecen cuando Compras registra el picking.' : 'Nada por acá.'}
        </div>
      )}
      <div className="space-y-2.5 pb-4">
        {lista.map((c) => {
          const pct = c.renglones ? Math.round((c.controlados / c.renglones) * 100) : 0
          return (
            <button key={c.factura_clave} type="button" onClick={() => setParams({ f: c.factura_clave })}
              className="w-full rounded-2xl border border-line bg-surface px-4 py-3 text-left shadow-soft transition hover:bg-surface2 active:scale-[0.99]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-display text-base font-bold text-ink">{c.proveedor}</span>
                {c.estado === 'terminado' ? (
                  c.con_diferencias
                    ? <span className="rounded-full border border-red-500/40 bg-red-500/10 px-2 text-xs font-bold text-red-400">Con diferencias</span>
                    : <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 text-xs font-bold text-emerald-400">OK</span>
                ) : c.estado === 'en_curso' ? (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 text-xs font-bold text-amber-400">{pct}%</span>
                ) : (
                  <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 text-xs font-bold text-sky-400">Nuevo</span>
                )}
              </div>
              <p className="text-xs text-sub">Fact. {c.n_factura} · OC {c.n_oc || '—'}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sub">
                <span><b className="text-ink">{c.renglones}</b> renglones · <b className="text-ink">{n0.format(c.unidades_picking)}</b> u.</span>
                {c.para_desglosar > 0 && c.estado !== 'terminado' && (
                  <span className="rounded-full border border-violet-500/40 bg-violet-500/10 px-2 font-bold text-violet-400">
                    {c.para_desglosar - c.desglosados} para desglosar
                  </span>
                )}
                {c.estado === 'en_curso' && c.iniciado_nombre && <span className="text-amber-300">{c.iniciado_nombre}</span>}
                {c.estado === 'terminado' && <span className="text-emerald-300">{c.terminado_nombre} · {fechaHora(c.terminado_at)}</span>}
              </div>
              {c.estado === 'en_curso' && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line"><div className="h-full bg-orange-500" style={{ width: `${pct}%` }} /></div>
              )}
            </button>
          )
        })}
      </div>
    </Layout>
  )
}

function DetalleFactura({
  factura,
  resumen,
  puedeContar,
  onVolver,
  onCambio,
}: {
  factura: string
  resumen: ControlResumen | null
  puedeContar: boolean
  onVolver: () => void
  onCambio: () => void
}) {
  const [lineas, setLineas] = useState<LineaControl[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<FiltroLinea>('faltan')
  const [q, setQ] = useState('')
  const [desglosando, setDesglosando] = useState<string | null>(null)
  const [terminando, setTerminando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      setError(null)
      setLineas(await lineasControl(factura))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [factura])
  useEffect(() => { void cargar() }, [cargar])

  const terminado = resumen?.estado === 'terminado'
  const editable = puedeContar && !terminado

  async function guardar(l: LineaControl, contado: number | null, motivo: string | null, desglose: Desglose[] | null) {
    await guardarLinea(factura, l, contado, motivo, desglose)
    await cargar()
    onCambio()
  }

  // Los renglones con color y talle del mismo artículo (y OC) van en una tarjeta con
  // grilla color × talle. Los de desglose también se juntan por artículo cuando traen
  // una dimensión (00 con talles → se agregan colores; color con U → se agregan talles);
  // los 00/U, una tarjeta por renglón.
  const tarjetas = useMemo<Tarjeta[]>(() => {
    const out: Tarjeta[] = []
    const grupos = new Map<string, Tarjeta>()
    for (const l of lineas ?? []) {
      let k = `A|${l.codigo}|${l.articulo}`
      if (l.requiere_desglose) {
        const sinC = esSinColor(l.color)
        const sinT = esSinTalle(l.talle)
        if (sinC && sinT) { out.push({ clave: claveLinea(l), lineas: [l], desglose: true }); continue }
        k = `D|${sinC ? 'T' : 'C'}|${l.codigo}|${l.articulo}`
      }
      const g = grupos.get(k)
      if (g) g.lineas.push(l)
      else { const n: Tarjeta = { clave: k, lineas: [l], desglose: l.requiere_desglose }; grupos.set(k, n); out.push(n) }
    }
    return out
  }, [lineas])

  // faltan/sobran por artículo (todos sus renglones de la factura)
  const difs = useMemo(() => difPorArticulo(lineas ?? []), [lineas])

  async function guardarVarias(items: ConteoItem[], extras?: { codigo: string; articulo: string; items: ExtraConteo[] }) {
    // de a varios renglones por vez para no hacer esperar con artículos de muchos talles
    for (let i = 0; i < items.length; i += 6)
      await Promise.all(items.slice(i, i + 6).map((it) => guardarLinea(factura, it.linea, it.contado, it.motivo, null)))
    // colores/talles que no están en el picking (sobrante)
    if (extras) await guardarExtras(factura, extras.codigo, extras.articulo, extras.items)
    await cargar()
    onCambio()
  }

  // Faltan = algún renglón sin contar; Listos = todo contado (a medida que se cuenta pasa de una a otra)
  const enPestana = useCallback((tj: Tarjeta, f: FiltroLinea) => {
    if (f === 'faltan') return tj.lineas.some((l) => l.contado == null)
    if (f === 'listos') return tj.lineas.every((l) => l.contado != null)
    if (f === 'desglosar') return tj.desglose
    // diferencia por artículo (el picking va por total, sin color ni talle)
    if (f === 'dif') return tj.lineas.some((l) => { const d = difs.porArticulo.get(l.articulo); return !!d && (d.faltan > 0 || d.sobran > 0) })
    return true
  }, [difs])
  const visibles = useMemo(() => {
    const t = q.trim().toUpperCase()
    return tarjetas.filter((tj) => {
      // con búsqueda se busca en todas las pestañas (el artículo puede estar en Listos)
      if (t) return tj.lineas.some((l) => [l.articulo, l.codigo ?? '', l.descripcion ?? '', l.color, l.talle, l.numero ?? ''].some((v) => String(v).toUpperCase().includes(t)))
      return enPestana(tj, filtro)
    })
  }, [tarjetas, q, filtro, enPestana])

  const enDesglose = desglosando ? tarjetas.find((tj) => tj.clave === desglosando) : null
  if (enDesglose && !enDesglose.desglose) {
    return (
      <GrillaConteo
        lineas={enDesglose.lineas}
        onVolver={() => setDesglosando(null)}
        onGuardar={async (items, extras) => {
          const l0 = enDesglose.lineas[0]
          const habia = enDesglose.lineas.some(esExtra)
          await guardarVarias(items, extras.length || habia ? { codigo: l0.codigo, articulo: l0.articulo, items: extras } : undefined)
          setDesglosando(null)
        }}
      />
    )
  }
  if (enDesglose) {
    return (
      <GrillaDesglose
        lineas={enDesglose.lineas}
        onVolver={() => setDesglosando(null)}
        onGuardar={async (items) => {
          // un renglón del picking por vez (cada uno guarda su parte de la grilla)
          for (const it of items) await guardarLinea(factura, it.linea, null, it.motivo, it.desglose)
          await cargar()
          onCambio()
          setDesglosando(null)
        }}
      />
    )
  }

  const delPicking = (lineas ?? []).filter((l) => !esExtra(l))
  const total = delPicking.length
  const hechos = delPicking.filter((l) => l.contado != null).length
  const paraDesglosar = tarjetas.filter((tj) => tj.desglose && tj.lineas.some((l) => l.contado == null)).length
  const { faltan, sobran } = difs
  const completo = total > 0 && hechos === total

  async function terminar() {
    if (!completo) return
    const dif = faltan || sobran ? `\n\nQueda con diferencias: ${faltan ? `faltan ${faltan} u.` : ''}${faltan && sobran ? ' · ' : ''}${sobran ? `sobran ${sobran} u.` : ''}` : ''
    if (!window.confirm(`¿Terminar el control físico?\nSe marca «Controlada» en Recepción INDO y se avisa al depósito.${dif}`)) return
    setTerminando(true)
    setError(null)
    try {
      await terminarControl(factura)
      setAviso('✓ Control físico terminado. Se avisó al depósito.')
      onCambio()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setTerminando(false)
    }
  }

  return (
    <div className="space-y-3 pb-6">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 text-sm font-medium text-sub hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Control físico
      </button>
      <div>
        <h1 className="font-display text-xl font-bold text-ink">{resumen?.proveedor ?? 'Factura'}</h1>
        <p className="text-sm text-sub">Fact. {resumen?.n_factura ?? factura.split('|')[1]} · OC {resumen?.n_oc || '—'}</p>
        {terminado && (
          <p className={`mt-1 text-sm font-semibold ${resumen?.con_diferencias ? 'text-red-400' : 'text-emerald-400'}`}>
            Terminado por {resumen?.terminado_nombre} · {fechaHora(resumen?.terminado_at)} {resumen?.con_diferencias ? '· con diferencias' : '· OK'}
          </p>
        )}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
        <div className={`h-full ${completo ? 'bg-emerald-500' : 'bg-orange-500'}`} style={{ width: `${total ? (hechos / total) * 100 : 0}%` }} />
      </div>
      <p className="text-xs text-sub">
        <b className="text-ink">{hechos} de {total}</b> controlados
        {paraDesglosar > 0 && <> · <b className="text-violet-400">{paraDesglosar} para desglosar</b></>}
      </p>

      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sub" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar artículo, descripción, color, talle u OC" enterKeyHint="search"
          className="h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-10 text-sm text-ink outline-none focus:border-orange-500" />
        {q && (
          <button type="button" onClick={() => setQ('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-sub hover:text-ink" aria-label="Borrar búsqueda">
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      {q.trim() && (
        <p className="text-xs text-sub">
          {visibles.length ? <><b className="text-ink">{visibles.length}</b> artículo(s) en todas las pestañas</> : 'Ningún artículo de esta factura coincide.'}
        </p>
      )}
      <div className="grid grid-cols-5 gap-1">
        {([['faltan', 'Faltan'], ['listos', 'Listos'], ['desglosar', 'Desglosar'], ['dif', 'Con dif.'], ['todos', 'Todos']] as const).map(([k, t]) => (
          <button key={k} type="button" onClick={() => { setFiltro(k); setQ('') }}
            className={`rounded-lg border px-0.5 py-1 text-xs font-bold leading-tight ${filtro === k && !q.trim() ? 'border-orange-600 bg-orange-600 text-white' : 'border-line bg-surface2 text-sub'}`}>
            {t}
            <span className={`block text-[11px] tabular-nums ${filtro === k && !q.trim() ? 'text-white/80' : 'text-sub'}`}>{tarjetas.filter((tj) => enPestana(tj, k)).length}</span>
          </button>
        ))}
      </div>
      {filtro === 'faltan' && lineas && lineas.length > 0 && !visibles.length && !q && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-6 text-center text-sm font-semibold text-emerald-400">
          ✓ No falta contar nada. Revisá «Listos» y terminá el control abajo.
        </div>
      )}

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-500">{error}</div>}
      {aviso && <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-center text-sm font-semibold text-emerald-400">{aviso}</div>}
      {!lineas && !error && <div className="flex items-center gap-2 text-sm text-sub"><Loader2 size={16} className="animate-spin" aria-hidden /> Cargando…</div>}
      {lineas && !lineas.length && (
        <div className="rounded-xl border border-line bg-surface px-4 py-8 text-center text-sm text-sub">Esta factura no tiene picking vivo.</div>
      )}

      <div className="space-y-2">
        {visibles.map((tj) =>
          !tj.desglose ? (
            <TarjetaArticulo key={tj.clave} lineas={tj.lineas} editable={editable} onContar={() => setDesglosando(tj.clave)} onGuardar={guardarVarias} />
          ) : (
            tj.lineas.length > 1
              ? <TarjetaDesgloseGrupo key={tj.clave} lineas={tj.lineas} editable={editable} onDesglosar={() => setDesglosando(tj.clave)} />
              : <TarjetaLinea key={tj.clave} l={tj.lineas[0]} editable={editable} onDesglosar={() => setDesglosando(tj.clave)} onGuardar={guardar} />
          ),
        )}
      </div>

      {editable && lineas && lineas.length > 0 && (
        <div className="sticky bottom-2 rounded-2xl border border-line bg-surface p-3 shadow-soft">
          {!completo ? (
            <p className="text-center text-sm text-sub">Faltan <b className="text-ink">{total - hechos}</b> renglón(es) para poder terminar.</p>
          ) : (
            <>
              {(faltan > 0 || sobran > 0) && (
                <p className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-300">
                  Hay diferencias: {faltan > 0 && <>faltan <b>{faltan}</b> u.</>}{faltan > 0 && sobran > 0 && ' · '}{sobran > 0 && <>sobran <b>{sobran}</b> u.</>}
                </p>
              )}
              <button type="button" onClick={() => void terminar()} disabled={terminando}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">
                {terminando && <Loader2 size={16} className="animate-spin" aria-hidden />} Terminar control físico
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface Tarjeta {
  clave: string
  lineas: LineaControl[]
  desglose: boolean
}

interface ConteoItem {
  linea: LineaControl
  contado: number | null
  motivo: string | null
}

/** Artículo con color y talle: grilla color × talle con lo del picking y lo contado */
function TarjetaArticulo({
  lineas,
  editable,
  onContar,
  onGuardar,
}: {
  lineas: LineaControl[]
  editable: boolean
  onContar: () => void
  onGuardar: (items: ConteoItem[], extras?: { codigo: string; articulo: string; items: ExtraConteo[] }) => Promise<void>
}) {
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const l0 = lineas[0]
  const { colores, talles, porCelda } = useMemo(() => ejesArticulo(lineas), [lineas])
  const picking = lineas.reduce((s, l) => s + l.picking, 0)
  const hechas = lineas.filter((l) => l.contado != null)
  const contado = hechas.reduce((s, l) => s + (l.contado ?? 0), 0)
  const completo = hechas.length === lineas.length
  // Se compara el total del artículo: el picking no trae color ni talle de verdad
  const todoOk = completo && contado === picking
  const pickingOk = todoOk
  const faltan = completo ? Math.max(0, picking - contado) : 0
  const sobran = completo ? Math.max(0, contado - picking) : 0
  const motivos = [...new Set(lineas.map((l) => l.motivo).filter(Boolean))].join(' · ')
  const borde = !hechas.length ? 'border-line' : !completo ? 'border-amber-500/50' : todoOk ? 'border-emerald-500/40' : faltan ? 'border-red-500/50' : 'border-lime-400/50'

  async function correr(items: ConteoItem[], sacarExtras = false) {
    setGuardando(true)
    setError(null)
    try {
      await onGuardar(items, sacarExtras ? { codigo: l0.codigo, articulo: l0.articulo, items: [] } : undefined)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className={`rounded-2xl border bg-surface p-3 ${borde}`}>
      <div className="flex items-center gap-1.5">
        <span className="font-display text-base font-bold text-ink">{l0.articulo}</span>
        <span className="rounded bg-surface2 px-1.5 text-xs font-bold text-sub">{colores.length} col. · {talles.length} talles</span>
        <span className="ml-auto font-display text-lg font-bold tabular-nums text-ink">{n0.format(picking)}</span>
      </div>
      <p className="truncate text-xs text-sub">{l0.descripcion || '—'}{l0.numero ? ` · OC ${l0.numero}` : ''}</p>

      <div className="mt-2 overflow-x-auto">
        <table className="border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th />
              {colores.map((c) => <th key={c} className="min-w-[2.75rem] px-1 text-center text-xs font-bold text-sky-400">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {talles.map((t) => (
              <tr key={t}>
                <th className="min-w-[2.75rem] pr-2 text-left font-bold text-violet-400">{nombreTalle(t)}</th>
                {colores.map((c) => {
                  const l = porCelda.get(`${c}|${t}`)
                  if (!l) return <td key={c} className="text-center text-sub/40">·</td>
                  // casilla: lo contado (sin juzgarla: la diferencia es del total del artículo)
                  const sin = l.contado == null
                  return (
                    <td key={c} className={`rounded-lg px-1 py-1 text-center font-bold tabular-nums ${sin ? 'bg-surface2 text-sub' : 'bg-sky-500/15 text-sky-300'}`} title={sin ? 'Sin contar' : `Contado ${l.contado}`}>
                      {sin ? '·' : l.contado}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-sub">
          {!hechas.length
            ? 'Sin contar'
            : <>Contado <b className={todoOk ? 'text-emerald-400' : faltan ? 'text-red-400' : completo ? 'text-lime-300' : 'text-amber-400'}>{n0.format(contado)}</b>
              {faltan ? ` · faltan ${faltan}` : ''}{sobran ? ` · sobran ${sobran}` : ''}{!completo ? ' · a medias' : ''}{motivos ? ` · ${motivos}` : ''}</>}
        </span>
        {editable && (
          <div className="ml-auto flex items-center gap-1.5">
            {hechas.length > 0 && (
              <button type="button" disabled={guardando} onClick={() => void correr(hechas.filter((l) => !esExtra(l)).map((l) => ({ linea: l, contado: null, motivo: null })), lineas.some(esExtra))}
                className="rounded-lg p-1.5 text-sub hover:text-red-400" aria-label="Sacar lo contado"><X size={15} aria-hidden /></button>
            )}
            <button type="button" onClick={onContar} className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold text-ink">Contar</button>
            {!pickingOk && (
              <button type="button" disabled={guardando}
                onClick={() => void correr(lineas.filter((l) => !esExtra(l) && l.contado !== l.picking).map((l) => ({ linea: l, contado: l.picking, motivo: null })))}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" title="Está todo lo del picking">
                {guardando ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Está todo
              </button>
            )}
            {pickingOk && <span className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-400"><Check size={15} aria-hidden /></span>}
          </div>
        )}
      </div>
      {error && <p className="mt-1.5 rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-xs text-red-400">{error}</p>}
    </div>
  )
}

/** Renglones de desglose del mismo artículo (00 con talles, o color con U): una tarjeta */
function TarjetaDesgloseGrupo({
  lineas,
  editable,
  onDesglosar,
}: {
  lineas: LineaControl[]
  editable: boolean
  onDesglosar: () => void
}) {
  const l0 = lineas[0]
  const porTalle = esSinColor(l0.color)
  const orden = [...lineas].sort((a, b) => (porTalle ? compararTalles(a.talle, b.talle) : a.color.localeCompare(b.color, 'es', { numeric: true })))
  const picking = lineas.reduce((s, l) => s + l.picking, 0)
  const hechas = lineas.filter((l) => l.contado != null)
  const contado = hechas.reduce((s, l) => s + (l.contado ?? 0), 0)
  const completo = hechas.length === lineas.length
  const faltan = completo ? Math.max(0, picking - contado) : 0
  const sobran = completo ? Math.max(0, contado - picking) : 0
  const todoOk = completo && !faltan && !sobran
  const motivos = [...new Set(lineas.map((l) => l.motivo).filter(Boolean))].join(' · ')
  const desglose = lineas.flatMap((l) => l.desglose ?? [])
  const borde = !hechas.length ? 'border-violet-500/60 shadow-[inset_3px_0_0_#8b5cf6]' : !completo ? 'border-amber-500/50' : todoOk ? 'border-emerald-500/40' : faltan ? 'border-red-500/50' : 'border-lime-400/50'

  return (
    <div className={`rounded-2xl border bg-surface p-3 ${borde}`}>
      <div className="flex items-center gap-1.5">
        <span className="font-display text-base font-bold text-ink">{l0.articulo}</span>
        <span className={`rounded px-1.5 text-xs font-bold ${porTalle ? 'border border-dashed border-violet-500/50 text-violet-300' : 'bg-surface2 text-sub'}`}>
          {porTalle ? l0.color || '00' : `${lineas.length} col.`}
        </span>
        <span className={`rounded px-1.5 text-xs font-bold ${porTalle ? 'bg-surface2 text-sub' : 'border border-dashed border-violet-500/50 text-violet-300'}`}>
          {porTalle ? `${lineas.length} talles` : l0.talle || 'U'}
        </span>
        <span className="ml-auto font-display text-lg font-bold tabular-nums text-ink">{n0.format(picking)}</span>
      </div>
      <p className="truncate text-xs text-sub">{l0.descripcion || '—'}{l0.numero ? ` · OC ${l0.numero}` : ''}</p>

      <div className="mt-2 flex flex-wrap gap-1">
        {orden.map((l) => {
          const est = estadoLinea(l)
          const cls = est === 'sin' ? 'bg-surface2 text-ink' : 'bg-sky-500/15 text-sky-300'
          return (
            <span key={claveLinea(l)} className={`rounded-lg px-2 py-1 text-xs tabular-nums ${cls}`}>
              <b className={porTalle ? 'text-violet-400' : 'text-sky-400'}>{porTalle ? nombreTalle(l.talle) : l.color}</b>{' '}
              {l.contado != null ? l.contado : l.picking}
            </span>
          )
        })}
      </div>

      <div className="mt-2 space-y-1.5">
        {hechas.length > 0 && <DesgloseChips desglose={desglose} />}
        <div className="flex items-center gap-2">
          <span className="text-xs text-sub">
            {!hechas.length
              ? porTalle ? 'Sin color: cargá los colores que hay en el piso' : 'Sin talle: cargá los talles que hay en el piso'
              : <>Contado <b className={todoOk ? 'text-emerald-400' : faltan ? 'text-red-400' : completo ? 'text-lime-300' : 'text-amber-400'}>{n0.format(contado)}</b>
                {faltan ? ` · faltan ${faltan}` : ''}{sobran ? ` · sobran ${sobran}` : ''}{!completo ? ' · a medias' : ''}{motivos ? ` · ${motivos}` : ''}</>}
          </span>
          {editable && (
            <button type="button" onClick={onDesglosar} className="ml-auto shrink-0 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-bold text-white">
              {!hechas.length ? 'Desglosar →' : 'Editar'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function TarjetaLinea({
  l,
  editable,
  onDesglosar,
  onGuardar,
}: {
  l: LineaControl
  editable: boolean
  onDesglosar: () => void
  onGuardar: (l: LineaControl, contado: number | null, motivo: string | null, desglose: Desglose[] | null) => Promise<void>
}) {
  const [abierto, setAbierto] = useState(false)
  const [valor, setValor] = useState(String(l.contado ?? l.picking))
  const [motivo, setMotivo] = useState(l.motivo ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const est = estadoLinea(l)

  async function guardar(contado: number | null, mot: string | null) {
    setGuardando(true)
    setError(null)
    try {
      await onGuardar(l, contado, mot, null)
      setAbierto(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  const n = parseInt(valor, 10)
  const nValido = Number.isFinite(n) && n >= 0
  const borde =
    l.requiere_desglose && est === 'sin' ? 'border-violet-500/60 shadow-[inset_3px_0_0_#8b5cf6]'
      : est === 'ok' ? 'border-emerald-500/40'
        : est === 'falta' ? 'border-red-500/50'
          : est === 'sobra' ? 'border-lime-400/50'
            : 'border-line'

  return (
    <div className={`rounded-2xl border bg-surface p-3 ${borde}`}>
      <div className="flex items-center gap-1.5">
        <span className="font-display text-base font-bold text-ink">{l.articulo}</span>
        <span className={`rounded px-1.5 text-xs font-bold ${l.requiere_desglose && ['', '0', '00'].includes(l.color) ? 'border border-dashed border-violet-500/50 text-violet-300' : 'bg-sky-500/15 text-sky-400'}`}>{l.color || '—'}</span>
        <span className={`rounded px-1.5 text-xs font-bold ${l.requiere_desglose && ['', 'U', 'UNICO'].includes(l.talle.toUpperCase()) ? 'border border-dashed border-violet-500/50 text-violet-300' : 'bg-violet-500/15 text-violet-400'}`}>{l.talle || '—'}</span>
        <span className="ml-auto font-display text-lg font-bold tabular-nums text-ink">{n0.format(l.picking)}</span>
      </div>
      <p className="truncate text-xs text-sub">{l.descripcion || '—'}{l.numero ? ` · OC ${l.numero}` : ''}</p>

      {l.requiere_desglose ? (
        <div className="mt-2 space-y-1.5">
          {l.contado != null && l.desglose && <DesgloseChips desglose={l.desglose} />}
          <div className="flex items-center gap-2">
            <span className="text-xs text-sub">
              {l.contado == null ? 'Sin color/talle: cargá lo que hay en el piso' : <>Contado <b className={est === 'ok' ? 'text-emerald-400' : est === 'falta' ? 'text-red-400' : 'text-lime-300'}>{n0.format(l.contado)}</b>{l.motivo ? ` · ${l.motivo}` : ''}</>}
            </span>
            {editable && (
              <button type="button" onClick={onDesglosar} className="ml-auto rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-bold text-white">
                {l.contado == null ? 'Desglosar →' : 'Editar'}
              </button>
            )}
          </div>
        </div>
      ) : abierto && editable ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-sub">Contado</span>
            <button type="button" onClick={() => setValor(String(Math.max(0, (nValido ? n : 0) - 1)))} className="h-9 w-9 rounded-lg border border-line bg-surface2 text-lg font-bold text-ink">−</button>
            <input inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, 5))}
              className="h-9 w-16 rounded-lg border border-line bg-surface2 text-center font-bold text-ink" aria-label="Unidades contadas" />
            <button type="button" onClick={() => setValor(String((nValido ? n : 0) + 1))} className="h-9 w-9 rounded-lg border border-line bg-surface2 text-lg font-bold text-ink">+</button>
          </div>
          {nValido && n < l.picking && (
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className="h-9 w-full rounded-lg border border-red-500/40 bg-surface2 px-2 text-sm text-ink">
              <option value="">Faltan {l.picking - n}: motivo…</option>
              {MOTIVOS_DIFERENCIA.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setAbierto(false)} className="flex-1 rounded-xl border border-line py-2 text-sm font-semibold text-sub">Cancelar</button>
            <button type="button" disabled={!nValido || guardando || (n < l.picking && !motivo)} onClick={() => void guardar(n, n < l.picking ? motivo : null)}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-sm font-bold text-white disabled:opacity-50">
              {guardando && <Loader2 size={14} className="animate-spin" aria-hidden />} Guardar
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <span className="text-xs text-sub">
            {l.contado == null ? 'Sin contar' : <>Contado <b className={est === 'ok' ? 'text-emerald-400' : est === 'falta' ? 'text-red-400' : 'text-lime-300'}>{n0.format(l.contado)}</b>{est === 'falta' ? ` · faltan ${l.picking - l.contado}` : est === 'sobra' ? ` · sobran ${l.contado - l.picking}` : ''}{l.motivo ? ` · ${l.motivo}` : ''}</>}
          </span>
          {editable && (
            <div className="ml-auto flex items-center gap-1.5">
              {l.contado != null && (
                <button type="button" onClick={() => void guardar(null, null)} className="rounded-lg p-1.5 text-sub hover:text-red-400" aria-label="Sacar lo contado"><X size={15} aria-hidden /></button>
              )}
              <button type="button" onClick={() => { setValor(String(l.contado ?? l.picking)); setAbierto(true) }} className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold text-ink">Contar</button>
              {est !== 'ok' && (
                <button type="button" disabled={guardando} onClick={() => void guardar(l.picking, null)}
                  className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" title="Está todo lo del picking">
                  {guardando ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />} Está todo
                </button>
              )}
              {est === 'ok' && <span className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-400"><Check size={15} aria-hidden /></span>}
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-1.5 rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-xs text-red-400">{error}</p>}
    </div>
  )
}
