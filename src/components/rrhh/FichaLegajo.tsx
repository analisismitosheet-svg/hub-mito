import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Camera, ImagePlus, Loader2, User, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { dow, ddmm, hhmm, horarioCorto, lunesDe, sumarDias, tramosDe, type Carga, type Emp, type Marcacion } from '@/lib/horarios'

/* ------------------------------------------------------------------ */
/*  Ficha del legajo (28/11/2026): pestaña «Por legajo» de Carga        */
/*  horaria y Marcaciones (se llega tocando un nombre). El mes completo */
/*  (26 al 25) de esa persona:                                          */
/*  lo planificado y lo que fichó cada día, con ausencias y llegadas    */
/*  tarde, y la foto a la derecha. Foto en el bucket privado            */
/*  legajos-fotos/<legajo>.jpg; la suben o cambian admin y rol rr_hh.   */
/* ------------------------------------------------------------------ */

const BUCKET = 'legajos-fotos'
const TOLERANCIA = 5
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const aMin = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))

/** Achica la foto a 800 px de lado como máximo y la pasa a JPG */
async function achicar(file: File): Promise<Blob> {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 800 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return await new Promise<Blob>((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo procesar la foto'))), 'image/jpeg', 0.85))
}

interface Props {
  emp: Emp
  desde: string
  hasta: string
  titulo: string
  /** admin o rol rr_hh: puede subir o cambiar la foto */
  puedeFoto: boolean
  feriados: Map<string, string>
  /** Si viene, se muestra como ventana con botón para cerrar; si no, dentro de la pestaña «Por legajo» */
  onClose?: () => void
}

export default function FichaLegajo({ emp, desde, hasta, titulo, puedeFoto, feriados, onClose }: Props) {
  const [cargas, setCargas] = useState<Map<string, Carga>>(new Map())
  const [marcas, setMarcas] = useState<Map<string, Marcacion>>(new Map())
  const [cargando, setCargando] = useState(true)
  const [foto, setFoto] = useState<string | null>(null)
  const [fotoLista, setFotoLista] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const ruta = `${emp.legajo}.jpg`

  useEffect(() => {
    const sb = supabase
    if (!sb) return
    setCargando(true)
    void Promise.all([
      sb.from('rrhh_carga_horaria').select('legajo,fecha,local,horario,horas,tipo').eq('legajo', emp.legajo).gte('fecha', desde).lte('fecha', hasta),
      sb.from('rrhh_marcaciones').select('legajo,fecha,local,marcas,horario,horas,incompleta').eq('legajo', emp.legajo).gte('fecha', desde).lte('fecha', hasta),
    ]).then(([c, m]) => {
      setCargas(new Map(((c.data as Carga[] | null) ?? []).map((x) => [x.fecha, { ...x, horas: Number(x.horas) }])))
      setMarcas(new Map(((m.data as Marcacion[] | null) ?? []).map((x) => [x.fecha, { ...x, horas: Number(x.horas) }])))
      setCargando(false)
    })
  }, [emp.legajo, desde, hasta])

  const leerFoto = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(ruta, 3600)
    setFoto(data?.signedUrl ? `${data.signedUrl}&v=${Date.now()}` : null)
    setFotoLista(true)
  }, [ruta])
  useEffect(() => { void leerFoto() }, [leerFoto])

  // Cerrar con Escape
  useEffect(() => {
    if (!onClose) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [onClose])

  async function subir(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file || !supabase) return
    setSubiendo(true); setError(null)
    try {
      const blob = await achicar(file)
      const { error: e } = await supabase.storage.from(BUCKET).upload(ruta, blob, { upsert: true, contentType: 'image/jpeg' })
      if (e) throw e
      await leerFoto()
    } catch (e) {
      setError(`No se pudo subir la foto: ${(e as Error).message}`)
    } finally {
      setSubiendo(false)
    }
  }

  const ultimoMarcado = useMemo(() => [...marcas.keys()].sort().pop() ?? '', [marcas])
  const semanas = useMemo(() => {
    const out: string[][] = []
    for (let l = lunesDe(desde); l <= hasta; l = sumarDias(l, 7)) out.push(Array.from({ length: 7 }, (_, i) => sumarDias(l, i)))
    return out
  }, [desde, hasta])

  // Resumen del mes
  const resumen = useMemo(() => {
    let plan = 0, marcado = 0, trabajados = 0, ausencias = 0, faltas = 0, tarde = 0, temprano = 0, manuales = 0, sinPareja = 0
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
      const c = cargas.get(f), m = marcas.get(f)
      const p = c?.tipo === 'trabajo' ? tramosDe(c.horario) : []
      plan += c?.horas ?? 0
      if (m) {
        marcado += m.horas; trabajados++
        const t = tramosDe(m.horario)
        if (p.length && t.length && aMin(t[0][0]) > aMin(p[0][0]) + TOLERANCIA) tarde++
        if (p.length && t.length && aMin(t[t.length - 1][1]) < aMin(p[p.length - 1][1]) - TOLERANCIA) temprano++
        manuales += (m.marcas ?? '').split(' ').filter((x) => x.endsWith('M')).length
        if (m.incompleta) sinPareja++
      } else if (p.length && f <= ultimoMarcado && !feriados.has(f)) ausencias++
      else if (c?.tipo === 'falta') faltas++
    }
    return { plan, marcado, trabajados, ausencias, faltas, tarde, temprano, manuales, sinPareja }
  }, [cargas, marcas, desde, hasta, ultimoMarcado, feriados])

  const dato = (t: string, v: string, clase = 'text-ink') => (
    <div className="rounded-xl border border-line bg-surface2 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wider text-sub/70">{t}</p>
      <p className={`text-base font-semibold tabular-nums ${clase}`}>{v}</p>
    </div>
  )

  return (
    <div
      className={onClose ? 'fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-6' : 'mb-4'}
      onClick={onClose} role={onClose ? 'dialog' : undefined} aria-modal={onClose ? true : undefined} aria-label={`Ficha de ${emp.nombre}`}
    >
      <div
        className={onClose ? 'w-full max-w-6xl rounded-2xl border border-line bg-[var(--surface-solid)] p-4 shadow-2xl' : 'rounded-2xl border border-line bg-surface p-4'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className={`text-xs font-bold ${emp.plan ? 'text-emerald-500' : 'text-sky-500'}`}>{emp.puesto || emp.local}</p>
            <h2 className="font-display text-xl font-semibold text-ink">{emp.nombre}</h2>
            <p className="text-sm text-sub">
              Legajo <b className="tabular-nums text-ink">{emp.legajo}</b> · {emp.local}
              {emp.horasSem != null && <> · {String(emp.horasSem).replace('.', ',')} h semanales</>} · {titulo} (del {ddmm(desde)} al {ddmm(hasta)})
            </p>
          </div>
          {onClose && <button onClick={onClose} className="rounded-lg p-1.5 text-sub hover:bg-surface2 hover:text-ink" aria-label="Cerrar"><X size={20} /></button>}
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_15rem]">
          {/* Mes completo */}
          <div className="min-w-0">
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {dato('Horas planificadas', hhmm(resumen.plan * 60))}
              {dato('Horas marcadas', marcas.size ? hhmm(resumen.marcado * 60) : '—', marcas.size && resumen.marcado + 1 < resumen.plan ? 'text-red-400' : 'text-ink')}
              {dato('Ausencias', marcas.size || resumen.faltas ? `${resumen.ausencias}${resumen.faltas ? ` + ${resumen.faltas} avisada${resumen.faltas > 1 ? 's' : ''}` : ''}` : '—', resumen.ausencias || resumen.faltas ? 'text-red-400' : 'text-ink')}
              {dato('Tarde / salió antes', marcas.size ? `${resumen.tarde} / ${resumen.temprano}` : '—', resumen.tarde + resumen.temprano ? 'text-amber-500' : 'text-ink')}
            </div>
            {cargando ? (
              <p className="flex items-center gap-2 py-8 text-sm text-sub"><Loader2 size={16} className="animate-spin" /> Cargando…</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[42rem] border-separate border-spacing-1 text-xs">
                  <thead>
                    <tr>{DIAS.map((d) => <th key={d} className="rounded-lg bg-rose-500/15 py-1 font-semibold text-rose-400">{d}</th>)}</tr>
                  </thead>
                  <tbody>
                    {semanas.map((fs) => (
                      <tr key={fs[0]}>
                        {fs.map((f) => {
                          if (f < desde || f > hasta) return <td key={f} />
                          const c = cargas.get(f), m = marcas.get(f)
                          const p = c?.tipo === 'trabajo' ? tramosDe(c.horario) : []
                          const t = tramosDe(m?.horario)
                          const tarde = !!(p.length && t.length && aMin(t[0][0]) > aMin(p[0][0]) + TOLERANCIA)
                          const temprano = !!(p.length && t.length && aMin(t[t.length - 1][1]) < aMin(p[p.length - 1][1]) - TOLERANCIA)
                          const fer = feriados.get(f)
                          const ausente = !m && p.length > 0 && !!ultimoMarcado && f <= ultimoMarcado && !fer
                          const fondo = ausente || c?.tipo === 'falta' ? 'border-red-500/40 bg-red-500/10' : c?.tipo === 'vacaciones' ? 'border-line bg-teal-500/10'
                            : c?.tipo === 'licencia' ? 'border-line bg-amber-500/10' : !p.length && !m ? 'border-line bg-sky-500/5' : 'border-line'
                          const manuales = new Set((m?.marcas ?? '').split(' ').filter((x) => x.endsWith('M')).map((x) => x.slice(0, -1)))
                          return (
                            <td key={f} className={`h-[4.75rem] rounded-lg border p-1.5 align-top ${fondo}`} title={fer}>
                              <div className="mb-0.5 flex items-center justify-between">
                                <span className={`text-[11px] font-semibold tabular-nums ${fer ? 'text-orange-500' : dow(f) === 0 ? 'text-rose-400' : 'text-sub'}`}>{ddmm(f)}</span>
                                {m && <span className="text-[10px] font-semibold tabular-nums text-ink">{hhmm(m.horas * 60)}</span>}
                              </div>
                              <p className="truncate text-[10px] text-sub" title="Planificado">
                                {c?.tipo === 'vacaciones' ? 'Vacaciones' : c?.tipo === 'licencia' ? 'Licencia' : c?.tipo === 'falta' ? `Falta avisada (${horarioCorto(c.horario)})` : p.length ? horarioCorto(c?.horario) : 'Franco'}
                              </p>
                              {m ? (
                                <div className="mt-0.5 space-y-px text-[11px] tabular-nums">
                                  {t.map(([a, b], i) => (
                                    <p key={i}>
                                      <span className={i === 0 && tarde ? 'font-semibold text-red-400' : 'text-ink'}>{a}{manuales.has(a) && <sup className="text-[8px] font-bold text-violet-400">M</sup>}</span>
                                      <span className="text-sub"> – </span>
                                      <span className={i === t.length - 1 && temprano ? 'font-semibold text-red-400' : 'text-ink'}>{b}{manuales.has(b) && <sup className="text-[8px] font-bold text-violet-400">M</sup>}</span>
                                    </p>
                                  ))}
                                  {m.incompleta && <p className="font-semibold text-amber-500">falta una fichada</p>}
                                </div>
                              ) : ausente ? (
                                <p className="mt-0.5 text-[11px] font-semibold text-red-400">Ausente</p>
                              ) : null}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-[11px] text-sub">
              Arriba de cada día, lo planificado; abajo, lo que fichó. <b className="text-red-400">Rojo</b>: llegó tarde o salió antes (más de {TOLERANCIA} min) ·
              <b className="text-violet-400"> M</b>: fichada cargada a mano
              {resumen.manuales ? ` (${resumen.manuales} en el mes)` : ''}{resumen.sinPareja ? ` · ${resumen.sinPareja} días con una fichada sin pareja` : ''}.
            </p>
          </div>

          {/* Foto */}
          <div className="order-first lg:order-none">
            <div className="overflow-hidden rounded-2xl border border-line bg-surface2">
              {!fotoLista ? (
                <div className="flex aspect-[3/4] items-center justify-center"><Loader2 size={20} className="animate-spin text-sub" /></div>
              ) : foto ? (
                <img src={foto} alt={`Foto de ${emp.nombre}`} className="aspect-[3/4] w-full object-cover" onError={() => setFoto(null)} />
              ) : (
                <div className="flex aspect-[3/4] flex-col items-center justify-center gap-2 p-4 text-center">
                  <User size={56} className="text-sub/40" aria-hidden />
                  <p className="text-sm text-sub">Sin foto</p>
                  {puedeFoto && (
                    <button onClick={() => input.current?.click()} disabled={subiendo} className="btn-press flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                      {subiendo ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Agregar foto
                    </button>
                  )}
                </div>
              )}
            </div>
            {foto && puedeFoto && (
              <button onClick={() => input.current?.click()} disabled={subiendo} className="btn-press mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs text-ink hover:bg-surface2 disabled:opacity-50">
                {subiendo ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />} Cambiar foto
              </button>
            )}
            <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void subir(e)} />
            {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
            {!puedeFoto && !foto && fotoLista && <p className="mt-2 text-center text-[11px] text-sub">La foto la carga RR. HH.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
