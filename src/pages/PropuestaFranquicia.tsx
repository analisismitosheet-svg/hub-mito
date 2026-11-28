import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Loader2, Minus, Plus, Search, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import FotoArticulo from '@/components/FotoArticulo'

/* ------------------------------------------------------------------ */
/*  /p/:token — lo que abre la franquicia desde el WhatsApp.            */
/*  Sin usuario: sólo ve su propuesta (RPC propuesta_franquicia_publica)*/
/*  y la confirma una vez (confirmar_propuesta_franquicia). No puede    */
/*  pedir más que el stock de MITO. Ver sql/franquicias_propuestas.sql. */
/* ------------------------------------------------------------------ */

interface ItemPub {
  id: number
  art: string
  descrip: string | null
  color: string | null
  talle: string | null
  sugerido: number
  vendido: number
  /** stock del local al armar la propuesta (sql/franquicias_link_stock_local.sql); falta en links viejos */
  stock_cli?: number | null
  maximo: number
  precio: number | null
  elegido: boolean | null
  cantidad: number | null
}
interface PropuestaPub {
  numero: string
  franquicia: string
  cliente: string | null
  tipo: 'reposicion' | 'calzado' | 'materiales' | null
  /** 'auto' = reposición diaria automática */
  origen?: string | null
  desde: string | null
  hasta: string | null
  vence_at: string
  /** Todo lo vendido del día (también lo que no se sugiere); falta en links viejos */
  venta_total?: number | null
  vencida: boolean
  confirmada: boolean
  confirmada_at: string | null
  /** número que confirmó (los links por número de la reposición automática) */
  confirmada_por?: string | null
  /** true si la confirmó este mismo número: si no, el cartel es de bloqueo */
  confirmada_por_mi?: boolean
  dragon_pedido?: string | null
  /** el pedido se anuló en Dragon (sql/franquicias_dragon_anulado.sql) */
  dragon_anulado_at?: string | null
  comentario: string | null
  /** Otra reposición de las mismas ventas la reemplazó (sql/franquicias_una_aceptacion.sql) */
  reemplazada?: boolean
  reemplazada_por_numero?: string | null
  /** la que la reemplazó ya fue aceptada (y cuándo / por quién) */
  reemplazo_aceptado?: boolean
  reemplazo_aceptado_at?: string | null
  reemplazo_aceptado_por?: string | null
  items: ItemPub[]
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
/** '2026-11-19' -> 'jueves 19/11' */
const diaLargo = (iso: string) => `${DIAS_SEMANA[new Date(`${iso}T12:00:00`).getDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const ayerAr = () => new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })

const fmtPesos = (n: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n)
const diaIso = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const fmtFecha = (iso: string) => new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso))
const fmtHora = (iso: string) => new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso))

export default function PropuestaFranquicia() {
  const { token = '' } = useParams()
  const [prop, setProp] = useState<PropuestaPub | null>(null)
  const [recarga, setRecarga] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // por ítem: true = sí, false = no, null = sin responder; y la cantidad
  const [si, setSi] = useState<Record<number, boolean | null>>({})
  const [cant, setCant] = useState<Record<number, number>>({})
  const [busca, setBusca] = useState('')
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [hecho, setHecho] = useState<{ unidades: number; total: number } | null>(null)
  /** Candado contra el doble toque: el estado de React tarda un render en cerrar el botón */
  const enviandoRef = useRef(false)

  useEffect(() => {
    if (!supabase) return
    void supabase.rpc('propuesta_franquicia_publica', { p_token: token }).then(({ data, error: e }) => {
      if (e) setError('No se pudo abrir la propuesta. Probá de nuevo en un rato.')
      else if (!data) setError('Este link no existe o ya no está disponible.')
      else {
        const p = data as PropuestaPub
        setProp(p)
        setSi(Object.fromEntries(p.items.map((i) => [i.id, p.confirmada ? Boolean(i.elegido) : null])))
        setCant(Object.fromEntries(p.items.map((i) => [i.id, p.confirmada ? (i.cantidad ?? 0) : Math.min(i.sugerido, i.maximo)])))
      }
      setCargando(false)
    })
  }, [token, recarga])

  // Buscador: filtra solo lo que se ve; lo elegido de los demás artículos se mantiene
  const visibles = useMemo(() => {
    const q = busca.trim().toUpperCase()
    const items = prop?.items ?? []
    if (!q) return items
    return items.filter((i) => `${i.art} ${i.descrip ?? ''} ${i.color ?? ''}`.toUpperCase().includes(q))
  }, [prop, busca])

  const cerrado = Boolean(prop?.confirmada || prop?.vencida || prop?.reemplazada || hecho)
  const elegidos = useMemo(() => (prop?.items ?? []).filter((i) => si[i.id] === true && (cant[i.id] ?? 0) > 0), [prop, si, cant])
  const unidades = elegidos.reduce((s, i) => s + (cant[i.id] ?? 0), 0)
  const total = elegidos.reduce((s, i) => s + (cant[i.id] ?? 0) * (i.precio ?? 0), 0)
  const sinResponder = (prop?.items ?? []).filter((i) => si[i.id] == null).length

  function cambiar(i: ItemPub, delta: number) {
    if (cerrado) return
    setCant((c) => ({ ...c, [i.id]: Math.max(0, Math.min(i.maximo, (c[i.id] ?? 0) + delta)) }))
    setSi((s) => ({ ...s, [i.id]: s[i.id] === false ? false : true }))
  }
  function todos(valor: boolean) {
    if (!prop || cerrado) return
    setSi(Object.fromEntries(prop.items.map((i) => [i.id, valor])))
  }

  async function confirmar() {
    if (!supabase || !prop || cerrado || enviandoRef.current) return
    if (sinResponder > 0 && !window.confirm(`Quedan ${sinResponder} artículo(s) sin marcar: se toman como "No". ¿Confirmás el pedido?`)) return
    if (enviandoRef.current) return
    enviandoRef.current = true
    setEnviando(true)
    setError(null)
    try {
      const { data, error: e } = await supabase.rpc('confirmar_propuesta_franquicia', {
        p_token: token,
        p_items: elegidos.map((i) => ({ id: i.id, cantidad: cant[i.id] ?? 0 })),
        p_comentario: comentario,
      })
      const r = (data ?? null) as { ok?: boolean; error?: string; unidades: number; total: number } | null
      const msj = e?.message ?? (r?.ok === false ? r.error ?? 'No se pudo confirmar el pedido.' : null)
      if (msj) {
        setError(msj)
        // Otro número u otra propuesta de las mismas ventas ya se aceptó: se recarga para mostrar el bloqueo
        if (/ya fue aceptado|reemplazada/i.test(msj)) setRecarga((n) => n + 1)
        return
      }
      if (r) setHecho({ unidades: r.unidades, total: Number(r.total) || 0 })
    } finally {
      enviandoRef.current = false
      setEnviando(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900">
      <header className="bg-neutral-950 px-4 pb-4 pt-5 text-white">
        <div className="mx-auto max-w-xl">
          <p className="font-display text-xl font-black tracking-tight text-red-500">MITO</p>
          <h1 className="mt-1 text-lg font-bold">{prop?.tipo === 'calzado' || prop?.tipo === 'materiales' ? 'Reposición de materiales' : prop?.hasta && prop.desde === prop.hasta ? 'Reposición diaria' : 'Propuesta de reposición'}</h1>
          {prop && (
            <p className="text-xs text-white/70">
              {prop.cliente || prop.franquicia} · N° {prop.numero}
              {!prop.confirmada && !prop.vencida && !prop.reemplazada && ` · válida hasta el ${fmtFecha(prop.vence_at)}`}
            </p>
          )}
          {/* Reposición diaria: que se vea de qué día es la venta (casi siempre, ayer) */}
          {prop && prop.tipo !== 'calzado' && prop.tipo !== 'materiales' && prop.hasta && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-amber-400 px-3 py-2.5 text-neutral-950">
              <span className="text-2xl leading-none" aria-hidden>📅</span>
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] font-extrabold uppercase tracking-wide">
                  {prop.desde && prop.desde !== prop.hasta ? 'Tu venta de estos días' : prop.hasta === ayerAr() ? 'Tu venta de ayer' : 'Tu venta del día'}
                </p>
                <p className="text-lg font-black first-letter:uppercase">
                  {prop.desde && prop.desde !== prop.hasta ? `${diaLargo(prop.desde)} al ${diaLargo(prop.hasta)}` : diaLargo(prop.hasta)}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 gap-1.5 text-center">
                <div className="rounded-xl bg-neutral-950/10 px-2 py-1 leading-tight">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-wide">Venta total</p>
                  <p className="text-base font-black tabular-nums">{prop.venta_total ?? prop.items.reduce((s, i) => s + (Number(i.vendido) || 0), 0)} <span className="text-[10px] font-bold">u.</span></p>
                </div>
                <div className="rounded-xl bg-neutral-950 px-2 py-1 leading-tight text-amber-300">
                  <p className="text-[9.5px] font-extrabold uppercase tracking-wide">Disponible a reponer</p>
                  <p className="text-base font-black tabular-nums">{prop.items.reduce((s, i) => s + Math.max(0, Math.min(i.sugerido, i.maximo)), 0)} <span className="text-[10px] font-bold">u.</span></p>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl px-3 pb-32 pt-3">
        {cargando && <p className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500"><Loader2 size={16} className="animate-spin" aria-hidden /> Abriendo la propuesta…</p>}
        {!cargando && !prop && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}

        {hecho && (
          <div className="py-10 text-center">
            <div className="mx-auto mb-3 grid h-16 w-16 place-items-center rounded-full bg-emerald-500 text-white"><Check size={32} aria-hidden /></div>
            <h2 className="text-lg font-bold">¡Pedido enviado!</h2>
            <p className="mt-1 text-sm text-neutral-600">MITO recibió tu pedido de la propuesta <b>{prop?.numero}</b>: {hecho.unidades} unidades{hecho.total ? ` · ${fmtPesos(hecho.total)}` : ''}.</p>
          </div>
        )}

        {prop && !hecho && (
          <>
            {prop.reemplazada ? (
              <div role="status" className="mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">
                <p className="text-base font-extrabold">🔒 {prop.reemplazo_aceptado ? 'Esta reposición ya fue aceptada' : 'Este link ya no sirve'}</p>
                <p className="mt-1 text-sm leading-relaxed">
                  {prop.reemplazo_aceptado ? (
                    <>
                      Esta venta ya se pidió con la reposición N° <b>{prop.reemplazada_por_numero}</b>
                      {prop.reemplazo_aceptado_por ? <> (la aceptó <b>+{prop.reemplazo_aceptado_por}</b>)</> : ''}
                      {prop.reemplazo_aceptado_at ? <> el <b>{fmtFecha(prop.reemplazo_aceptado_at)} a las {fmtHora(prop.reemplazo_aceptado_at)} hs</b></> : ''}.
                    </>
                  ) : (
                    <>MITO te mandó una propuesta nueva para esta venta: la N° <b>{prop.reemplazada_por_numero}</b>. Abrí el último link que te llegó.</>
                  )}
                  <br /><b>El formulario quedó bloqueado</b> para no duplicar el pedido.
                </p>
              </div>
            ) : prop.dragon_anulado_at ? (
              <div role="status" className="mb-3 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-800">
                <p className="text-base font-extrabold">✕ Este pedido fue anulado</p>
                <p className="mt-1 text-sm leading-relaxed">
                  MITO anuló el pedido{prop.dragon_pedido ? <> N° <b>{prop.dragon_pedido}</b></> : ''} el <b>{fmtFecha(prop.dragon_anulado_at)}</b>: no se va a preparar ni enviar. Abajo quedan las cantidades que se habían confirmado.
                </p>
              </div>
            ) : prop.confirmada && prop.confirmada_por_mi === false ? (
              <div role="status" className="mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">
                <p className="text-base font-extrabold">🔒 Este pedido ya fue aceptado</p>
                <p className="mt-1 text-sm leading-relaxed">
                  Otro contacto de tu franquicia{prop.confirmada_por ? <> (<b>+{prop.confirmada_por}</b>)</> : ''} ya confirmó esta reposición
                  {prop.confirmada_at ? <> el <b>{fmtFecha(prop.confirmada_at)} a las {fmtHora(prop.confirmada_at)} hs</b></> : ''} y ya entró en preparación en MITO.
                  <br /><b>El formulario quedó bloqueado</b> para no duplicar el pedido. Abajo están las cantidades que se confirmaron:
                </p>
              </div>
            ) : prop.confirmada && (
              <p className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                {prop.confirmada_por ? '✓ Confirmaste' : 'Este pedido ya fue confirmado'}{prop.confirmada_at ? ` el ${fmtFecha(prop.confirmada_at)} a las ${fmtHora(prop.confirmada_at)} hs` : ''}
                {prop.dragon_pedido ? <> y ya está cargado en MITO (pedido N° <b>{prop.dragon_pedido}</b>)</> : ''}. Así quedó:
              </p>
            )}
            {prop.vencida && (
              <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Esta propuesta venció. Pedile a MITO una nueva.</p>
            )}
            {!cerrado && (
              <>
                <p className="mb-2 text-xs text-neutral-600">
                  {prop.desde && prop.hasta && (prop.desde === prop.hasta
                    ? <>Según lo que vendiste {prop.hasta === ayerAr() ? 'ayer' : 'el'} <b>{diaLargo(prop.hasta)}</b>. </>
                    : <>Según tu venta del <b>{diaIso(prop.desde)} al {diaIso(prop.hasta)}</b>. </>)}
                  Marcá lo que querés que te enviemos. Podés cambiar las cantidades (hasta lo que hay en stock).
                </p>
                <div className="mb-3 flex gap-2">
                  <button type="button" onClick={() => todos(true)} className="flex-1 rounded-xl border border-neutral-300 bg-white py-2 text-xs font-bold text-neutral-700">✓ Quiero todo</button>
                  <button type="button" onClick={() => todos(false)} className="flex-1 rounded-xl border border-neutral-300 bg-white py-2 text-xs font-bold text-neutral-700">✕ Nada</button>
                </div>
              </>
            )}

            {prop.items.length > 1 && (
              <label className="sticky top-0 z-10 mb-2 flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm shadow-sm">
                <Search size={15} className="shrink-0 text-neutral-400" aria-hidden />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar artículo o nombre"
                  aria-label="Buscar artículo o nombre"
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-neutral-400"
                />
                {busca && (
                  <button type="button" onClick={() => setBusca('')} aria-label="Borrar búsqueda" className="text-neutral-400"><X size={15} aria-hidden /></button>
                )}
              </label>
            )}
            {visibles.length === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-300 bg-white p-4 text-center text-sm text-neutral-500">Ningún artículo coincide con «{busca}».</p>
            )}

            <ul className="flex flex-col gap-2">
              {visibles.map((i) => {
                const v = si[i.id]
                const c = cant[i.id] ?? 0
                return (
                  <li key={i.id} className={`rounded-2xl border-[1.5px] p-3 transition ${v === true ? 'border-emerald-500 bg-emerald-50' : v === false ? 'border-neutral-200 bg-white opacity-50' : 'border-neutral-200 bg-white'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <FotoArticulo codigo={i.art} nombre={i.descrip} size={64} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold">{i.art}</p>
                        <p className="truncate text-xs text-neutral-500">{i.descrip || '—'}</p>
                        <p className="mt-0.5 text-[11px] text-neutral-600">
                          Color {i.color || 'U'} · Talle {i.talle || '—'}{i.precio ? ` · ${fmtPesos(i.precio)} c/u` : ''}
                        </p>
                        <p className="mt-1 flex flex-wrap gap-1 text-[11.5px] font-semibold">
                          {i.stock_cli != null && (
                            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-sky-800">Stock local = {i.stock_cli}</span>
                          )}
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-amber-800">Venta = {i.vendido}</span>
                          <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-emerald-800">Propuesta de reposición = {i.sugerido}</span>
                          <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-violet-800" title="Es lo máximo que podés pedir de este artículo">Disponible MITO = {i.maximo}</span>
                        </p>
                      </div>
                      {v === true && i.precio ? <p className="shrink-0 text-sm font-bold tabular-nums">{fmtPesos(c * i.precio)}</p> : null}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="inline-flex overflow-hidden rounded-xl border border-neutral-300">
                        <button type="button" disabled={cerrado} onClick={() => setSi((s) => ({ ...s, [i.id]: true }))} className={`px-3 py-1.5 text-xs font-extrabold ${v === true ? 'bg-emerald-500 text-white' : 'bg-white text-neutral-600'}`}>Sí</button>
                        <button type="button" disabled={cerrado} onClick={() => setSi((s) => ({ ...s, [i.id]: false }))} className={`px-3 py-1.5 text-xs font-extrabold ${v === false ? 'bg-red-500 text-white' : 'bg-white text-neutral-600'}`}>No</button>
                      </span>
                      {v !== false && (
                        <span className="inline-flex items-center overflow-hidden rounded-xl border border-neutral-300 bg-white">
                          <button type="button" aria-label="Menos" disabled={cerrado || c <= 0} onClick={() => cambiar(i, -1)} className="grid h-8 w-8 place-items-center bg-neutral-100 disabled:opacity-40"><Minus size={14} aria-hidden /></button>
                          <span className="w-9 text-center text-sm font-black tabular-nums">{c}</span>
                          <button type="button" aria-label="Más" disabled={cerrado || c >= i.maximo} onClick={() => cambiar(i, 1)} className="grid h-8 w-8 place-items-center bg-neutral-100 disabled:opacity-40"><Plus size={14} aria-hidden /></button>
                        </span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>

            {!cerrado ? (
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Comentario para MITO (opcional)" maxLength={500} className="mt-3 min-h-[60px] w-full rounded-xl border border-neutral-300 bg-white p-2 text-sm" />
            ) : prop.comentario ? (
              <p className="mt-3 text-xs text-neutral-600">Tu comentario: <b>{prop.comentario}</b></p>
            ) : null}
            {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          </>
        )}
      </main>

      {prop && !hecho && (
        <div className="fixed inset-x-0 bottom-0 border-t border-neutral-200 bg-white px-3 py-3">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="flex-1 text-xs text-neutral-600">
              <b className="text-base text-neutral-900 tabular-nums">{unidades}</b> unidades · {elegidos.length} artículos
              {total > 0 && <><br /><b className="text-sm text-neutral-900 tabular-nums">{fmtPesos(total)}</b></>}
            </div>
            {!cerrado && (
              <button type="button" onClick={() => void confirmar()} disabled={enviando || unidades === 0} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-3 text-sm font-extrabold text-white disabled:opacity-50">
                {enviando ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Check size={15} aria-hidden />} Confirmar pedido
              </button>
            )}
            {cerrado && !prop.confirmada && <X size={18} className="text-neutral-400" aria-hidden />}
          </div>
        </div>
      )}
    </div>
  )
}
