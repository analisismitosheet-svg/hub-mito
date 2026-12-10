import { useEffect, useMemo, useState } from 'react'
import { Check, FileUp, Loader2, Paperclip, Plus, Undo2, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { PLAZOS } from '@/lib/ordenesCompra'
import {
  altasEnFlexxus, avisarAlta, cargarAltas, cuitLindo, cuitValido, pedirAlta, resolverAlta, soloDigitos, urlConstancia,
  type AltaProveedor, type NuevaAlta,
} from '@/lib/altasProveedor'

/* Órdenes de compras · Solicitud de alta de proveedor en Flexxus (sql/ordenes_compra_altas_proveedor.sql).
   Cualquiera con la pantalla pide el alta con la constancia de CUIT en PDF, contacto, alias y forma/plazo de pago.
   Administración (ordenes_compra.flexxus) lo carga a mano en Flexxus y la marca «Dada de alta» o la rechaza. */

const campoCls = 'h-9 w-full rounded-xl border border-line bg-surface2 px-3 text-sm text-ink outline-none'
const lbl = 'mb-1 block text-[10.5px] font-bold uppercase tracking-wide text-sub'
const FORMAS: Array<[string, string]> = [['Bancos', 'Bancos (transferencia, e-cheq…)'], ['Cheques3ros', 'Cheques de terceros'], ['Efectivo', 'Efectivo'], ['MercadoPago', 'Mercado Pago']]
const nombreForma = (k: string) => FORMAS.find(([c]) => c === k)?.[1] ?? k
const ESTADO: Record<string, { txt: string; cls: string }> = {
  pendiente: { txt: 'Pendiente', cls: 'border-amber-400/40 text-amber-300' },
  alta: { txt: 'Dada de alta', cls: 'border-emerald-400/40 text-emerald-300' },
  rechazada: { txt: 'Rechazada', cls: 'border-red-400/40 text-red-300' },
}
const fecha = (s: string | null) => (s ? new Date(s).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
const VACIA: NuevaAlta = { razon_social: '', cuit: '', contacto: '', telefono: '', mail: '', alias: '', banco: '', cbu: '', titular: '', forma_pago: '', plazo_pago: '', observacion: '' }

export default function AltasProveedorOc({ inicial, nueva, onCerrar }: {
  /** Datos con que arranca la solicitud (ej. lo escrito en Razón social de la OC). */
  inicial?: Partial<NuevaAlta>
  /** Abrir directo en el formulario de nueva solicitud. */
  nueva?: boolean
  onCerrar: () => void
}) {
  const { isAdmin, can } = useAuth()
  const resuelve = isAdmin || can('ordenes_compra.flexxus')
  const [vista, setVista] = useState<'lista' | 'nueva'>(nueva ? 'nueva' : 'lista')
  const [lista, setLista] = useState<AltaProveedor[] | null>(null)
  const [enFlexxus, setEnFlexxus] = useState<Record<string, { codigo: string; razon_social: string }>>({})
  const [filtro, setFiltro] = useState<'pendiente' | 'todas'>('pendiente')
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const recargar = async () => {
    try {
      const l = await cargarAltas()
      setLista(l)
      setEnFlexxus(await altasEnFlexxus(l.filter((a) => a.estado === 'pendiente').map((a) => a.cuit)))
    } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => { void recargar() }, [])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="max-h-[calc(100vh-24px)] w-full max-w-3xl overflow-auto rounded-3xl border border-line bg-[#0c0c11] shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
          <h2 className="font-display text-lg font-bold text-ink">{vista === 'nueva' ? 'Solicitar alta de proveedor en Flexxus' : 'Altas de proveedor en Flexxus'}</h2>
          <div className="flex items-center gap-2">
            {vista === 'lista'
              ? <button onClick={() => { setVista('nueva'); setAviso(null) }} className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-lime-600 px-3 text-sm font-semibold text-white hover:bg-lime-700"><Plus size={15} aria-hidden /> Nueva solicitud</button>
              : <button onClick={() => setVista('lista')} className="h-9 rounded-xl border border-line px-3 text-sm text-ink hover:bg-surface2">Ver solicitudes</button>}
            <button onClick={onCerrar} className="rounded-lg border border-line p-1.5 text-sub hover:bg-surface2" aria-label="Cerrar"><X size={16} /></button>
          </div>
        </div>
        {error && <p className="mx-5 mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {aviso && <p className="mx-5 mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{aviso}</p>}
        {vista === 'nueva'
          ? <FormAlta inicial={inicial} onError={setError}
              onListo={(id, rs, tg) => { setError(null); setAviso(`Solicitud N° ${id} enviada: Administración da de alta a ${rs} en Flexxus. ${tg}`); setVista('lista'); void recargar() }} />
          : <Lista lista={lista} filtro={filtro} setFiltro={setFiltro} enFlexxus={enFlexxus} resuelve={resuelve}
              onError={setError} onCambio={() => void recargar()} />}
      </div>
    </div>
  )
}

function FormAlta({ inicial, onListo, onError }: { inicial?: Partial<NuevaAlta>; onListo: (id: number, razon: string, aviso: string) => void; onError: (e: string | null) => void }) {
  const [f, setF] = useState<NuevaAlta>({ ...VACIA, ...inicial })
  const [pdf, setPdf] = useState<File | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [intento, setIntento] = useState(false)
  const set = <K extends keyof NuevaAlta>(k: K, v: NuevaAlta[K]) => setF((x) => ({ ...x, [k]: v }))
  const [yaEsta, setYaEsta] = useState<{ codigo: string; razon_social: string } | null>(null)

  const cuitD = soloDigitos(f.cuit)
  useEffect(() => {
    setYaEsta(null)
    if (cuitD.length !== 11) return
    void altasEnFlexxus([cuitD]).then((m) => setYaEsta(m[cuitD] ?? null))
  }, [cuitD])

  const faltas = useMemo(() => {
    const l: string[] = []
    if (!f.razon_social.trim()) l.push('razón social')
    if (!cuitValido(f.cuit)) l.push('CUIT válido')
    if (!pdf) l.push('constancia de CUIT en PDF')
    if (!f.telefono.trim()) l.push('teléfono')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.mail.trim())) l.push('mail válido')
    if (!f.alias.trim()) l.push('alias')
    if (f.cbu.trim() && soloDigitos(f.cbu).length !== 22) l.push('CBU/CVU de 22 números')
    if (!f.forma_pago) l.push('forma de pago')
    if (!f.plazo_pago) l.push('plazo de pago')
    return l
  }, [f, pdf])

  const elegirPdf = (a: File | undefined) => {
    if (!a) return
    if (a.type !== 'application/pdf' && !a.name.toLowerCase().endsWith('.pdf')) { onError('La constancia tiene que ser un PDF'); return }
    if (a.size > 10 * 1024 * 1024) { onError('El PDF pesa más de 10 MB'); return }
    onError(null)
    setPdf(a)
  }
  const enviar = async () => {
    setIntento(true)
    if (faltas.length || !pdf) return
    setEnviando(true)
    try {
      const id = await pedirAlta({ ...f, cuit: cuitD }, pdf)
      const aviso = await avisarAlta(id)
      onListo(id, f.razon_social.trim().toUpperCase(), aviso)
    } catch (e) { onError((e as Error).message) } finally { setEnviando(false) }
  }
  const mal = (cond: boolean) => (intento && cond ? ' ring-1 ring-red-500/70' : '')

  return (
    <div className="grid gap-x-4 gap-y-3 px-5 py-4 sm:grid-cols-2">
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Proveedor</p>
      <div className="sm:col-span-2"><span className={lbl}>Razón social *</span>
        <input value={f.razon_social} onChange={(e) => set('razon_social', e.target.value)} className={campoCls + mal(!f.razon_social.trim())} /></div>
      <div><span className={lbl}>CUIT *</span>
        <input value={f.cuit} onChange={(e) => set('cuit', e.target.value)} onBlur={() => set('cuit', cuitLindo(f.cuit))} inputMode="numeric" placeholder="30-12345678-9"
          className={campoCls + mal(!cuitValido(f.cuit))} />
        {cuitD.length === 11 && !cuitValido(f.cuit) && <p className="mt-1 text-xs text-red-300">El CUIT no es válido (dígito verificador)</p>}
        {yaEsta && <p className="mt-1 text-xs text-amber-300">Ya está en Flexxus: {yaEsta.codigo} · {yaEsta.razon_social}</p>}</div>
      <div><span className={lbl}>Constancia de CUIT (PDF) *</span>
        <label className={`flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 text-sm ${pdf ? 'border-lime-500/50 text-lime-200' : 'border-teal-500/50 text-teal-200 hover:bg-teal-500/10'}${mal(!pdf)}`}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); elegirPdf(e.dataTransfer.files?.[0]) }}>
          {pdf ? <Paperclip size={14} aria-hidden /> : <FileUp size={14} aria-hidden />}
          <span className="truncate">{pdf ? pdf.name : 'Subir o arrastrar el PDF'}</span>
          <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => elegirPdf(e.target.files?.[0])} />
        </label></div>

      <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Datos de contacto</p>
      <div><span className={lbl}>Contacto</span><input value={f.contacto} onChange={(e) => set('contacto', e.target.value)} placeholder="Nombre de quien atiende" className={campoCls} /></div>
      <div><span className={lbl}>Teléfono *</span><input value={f.telefono} onChange={(e) => set('telefono', e.target.value)} inputMode="tel" className={campoCls + mal(!f.telefono.trim())} /></div>
      <div className="sm:col-span-2"><span className={lbl}>Mail *</span><input value={f.mail} onChange={(e) => set('mail', e.target.value)} type="email" className={campoCls + mal(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.mail.trim()))} /></div>

      <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Datos bancarios para pagar</p>
      <div><span className={lbl}>Alias *</span><input value={f.alias} onChange={(e) => set('alias', e.target.value)} placeholder="proveedor.pagos.mp" className={campoCls + mal(!f.alias.trim())} /></div>
      <div><span className={lbl}>Banco (opcional)</span><input value={f.banco} onChange={(e) => set('banco', e.target.value)} className={campoCls} /></div>
      <div><span className={lbl}>CBU / CVU (opcional)</span><input value={f.cbu} onChange={(e) => set('cbu', e.target.value)} inputMode="numeric" placeholder="22 números" className={campoCls + mal(!!f.cbu.trim() && soloDigitos(f.cbu).length !== 22)} /></div>
      <div><span className={lbl}>Titular de la cuenta (opcional)</span><input value={f.titular} onChange={(e) => set('titular', e.target.value)} className={campoCls} /></div>

      <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Forma y plazo de pago</p>
      <div><span className={lbl}>Forma de pago *</span>
        <select value={f.forma_pago} onChange={(e) => setF((x) => ({ ...x, forma_pago: e.target.value, plazo_pago: '' }))} className={campoCls + mal(!f.forma_pago)}>
          <option value="">—</option>{FORMAS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select></div>
      <div><span className={lbl}>Plazo de pago *</span>
        <select value={f.plazo_pago} onChange={(e) => set('plazo_pago', e.target.value)} disabled={!f.forma_pago} className={campoCls + mal(!f.plazo_pago)}>
          <option value="">{f.forma_pago ? '—' : 'Elegí la forma primero'}</option>{(PLAZOS[f.forma_pago] ?? []).map((p) => <option key={p}>{p}</option>)}
        </select></div>
      <div className="sm:col-span-2"><span className={lbl}>Observación</span>
        <textarea value={f.observacion} onChange={(e) => set('observacion', e.target.value)} className="min-h-[56px] w-full rounded-xl border border-line bg-surface2 p-2.5 text-sm text-ink outline-none"
          placeholder="Qué se le compra, quién lo recomienda, etc." /></div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3 sm:col-span-2">
        {intento && faltas.length > 0 && <p className="mr-auto text-xs text-amber-300">Falta: {faltas.join(', ')}</p>}
        <button onClick={() => void enviar()} disabled={enviando}
          className="btn-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-lime-600 px-4 text-sm font-semibold text-white hover:bg-lime-700 disabled:opacity-60">
          {enviando && <Loader2 size={14} className="animate-spin" aria-hidden />} Enviar solicitud de alta
        </button>
      </div>
    </div>
  )
}

function Lista({ lista, filtro, setFiltro, enFlexxus, resuelve, onError, onCambio }: {
  lista: AltaProveedor[] | null; filtro: 'pendiente' | 'todas'; setFiltro: (f: 'pendiente' | 'todas') => void
  enFlexxus: Record<string, { codigo: string; razon_social: string }>; resuelve: boolean
  onError: (e: string | null) => void; onCambio: () => void
}) {
  const [abierta, setAbierta] = useState<number | null>(null)
  const [codigo, setCodigo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState<number | null>(null)
  if (!lista) return <p className="flex items-center gap-2 px-5 py-6 text-sm text-sub"><Loader2 size={15} className="animate-spin" /> Cargando…</p>
  const pend = lista.filter((a) => a.estado === 'pendiente').length
  const ver = filtro === 'pendiente' ? lista.filter((a) => a.estado === 'pendiente') : lista

  const hacer = async (id: number, fn: () => Promise<void>) => {
    setOcupado(id)
    try { await fn(); onError(null); setAbierta(null); onCambio() } catch (e) { onError((e as Error).message) } finally { setOcupado(null) }
  }
  const abrirPdf = async (path: string) => {
    const u = await urlConstancia(path)
    if (u) window.open(u, '_blank', 'noopener'); else onError('No se pudo abrir la constancia')
  }

  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {(['pendiente', 'todas'] as const).map((k) => (
          <button key={k} onClick={() => setFiltro(k)} className={`h-8 rounded-xl border px-3 ${filtro === k ? 'border-lime-500 bg-lime-500/15 text-lime-200' : 'border-line text-sub hover:text-ink'}`}>
            {k === 'pendiente' ? `Pendientes (${pend})` : `Todas (${lista.length})`}</button>
        ))}
        <span className="text-xs text-sub">{resuelve ? 'Cargalas en Flexxus y marcalas como dadas de alta.' : 'Ves las que pediste vos.'}</span>
      </div>
      {ver.length === 0 && <p className="rounded-xl border border-line p-4 text-sm text-sub">{filtro === 'pendiente' ? 'No hay solicitudes pendientes.' : 'Todavía no hay solicitudes.'}</p>}
      <ul className="space-y-2">
        {ver.map((a) => {
          const fx = enFlexxus[a.cuit]
          const e = ESTADO[a.estado]
          return (
            <li key={a.id} className="rounded-2xl border border-line bg-surface2/40 p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{a.razon_social} <span className="font-normal text-sub">· CUIT {cuitLindo(a.cuit)}</span></p>
                  <p className="text-xs text-sub">N° {a.id} · pedida por {a.pedida_por_nombre ?? '—'} el {fecha(a.pedida_at)}</p>
                </div>
                <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${e.cls}`}>{e.txt}{a.estado === 'alta' && a.flexxus_codigo ? ` · ${a.flexxus_codigo}` : ''}</span>
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[auto_1fr_auto_1fr]">
                <dt className="text-sub">Contacto</dt><dd className="text-ink">{[a.contacto, a.telefono].filter(Boolean).join(' · ')}</dd>
                <dt className="text-sub">Mail</dt><dd className="text-ink">{a.mail}</dd>
                <dt className="text-sub">Alias</dt><dd className="font-mono text-ink">{a.alias}</dd>
                <dt className="text-sub">Banco</dt><dd className="text-ink">{[a.banco, a.cbu && `CBU ${a.cbu}`, a.titular].filter(Boolean).join(' · ') || '—'}</dd>
                <dt className="text-sub">Pago</dt><dd className="text-ink">{nombreForma(a.forma_pago)} · {a.plazo_pago}</dd>
                <dt className="text-sub">Constancia</dt><dd><button onClick={() => void abrirPdf(a.constancia_path)} className="inline-flex items-center gap-1 text-sky-400 hover:underline"><Paperclip size={12} /> Ver PDF</button></dd>
              </dl>
              {a.observacion && <p className="mt-1 text-xs text-sub">Obs.: {a.observacion}</p>}
              {a.estado === 'rechazada' && <p className="mt-1 text-xs text-red-300">Rechazada por {a.resuelta_por_nombre}: {a.motivo}</p>}
              {a.estado === 'alta' && <p className="mt-1 text-xs text-emerald-300">Dada de alta por {a.resuelta_por_nombre} el {fecha(a.resuelta_at)}</p>}
              {a.estado === 'pendiente' && fx && <p className="mt-1 text-xs text-amber-300">Ya aparece en Flexxus: {fx.codigo} · {fx.razon_social}</p>}

              {resuelve && a.estado === 'pendiente' && abierta !== a.id && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button onClick={() => { setAbierta(a.id); setCodigo(fx?.codigo ?? ''); setMotivo('') }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/10"><Check size={13} /> Dada de alta / rechazar</button>
                </div>
              )}
              {resuelve && a.estado !== 'pendiente' && (
                <button disabled={ocupado === a.id} onClick={() => void hacer(a.id, () => resolverAlta(a.id, 'pendiente'))}
                  className="mt-2 inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-sub hover:text-ink"><Undo2 size={12} /> Volver a pendiente</button>
              )}
              {abierta === a.id && (
                <div className="mt-2 grid gap-2 rounded-xl border border-line p-2.5 sm:grid-cols-[1fr_auto]">
                  <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Código del proveedor en Flexxus" className={campoCls} />
                  <button disabled={ocupado === a.id || !codigo.trim()} onClick={() => void hacer(a.id, () => resolverAlta(a.id, 'alta', codigo))}
                    className="h-9 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">Marcar dada de alta</button>
                  <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo del rechazo" className={campoCls} />
                  <div className="flex gap-2">
                    <button disabled={ocupado === a.id || !motivo.trim()} onClick={() => void hacer(a.id, () => resolverAlta(a.id, 'rechazada', undefined, motivo))}
                      className="h-9 rounded-xl border border-red-500/50 px-3 text-sm text-red-300 hover:bg-red-500/10 disabled:opacity-50">Rechazar</button>
                    <button onClick={() => setAbierta(null)} className="h-9 rounded-xl border border-line px-3 text-sm text-ink hover:bg-surface2">Cerrar</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
