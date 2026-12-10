import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Loader2, Paperclip, Plus, ScanText, Trash2, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import {
  AREAS, AREA_POR_PERMISO, BASES_DRAGON, CONDICIONES_DRAGON, IVA, LISTAS_DRAGON, MOTIVOS_DRAGON, PLAZOS, PLAZO_A_CONDICION, TIPOS,
  buscarArticulos, buscarProveedoresDragon, buscarProveedoresOc, datosArticulosDragon, datosProveedorDragon, datosProveedorHistorial, datosProveedorPorCodigo, cuitProveedorDragon, mismoCuit, proveedoresDragonPorCuit, guardarOrden, leerTxtArticulos, mandarADragon, pedirAutorizacion, pesos,
  buscarEmpleadosOc, miLegajoOc, type EmpleadoOc,
  cargarSubtipos, netoItem, separarVariante, subirArchivo, totalItems, variantesArticulo, type SubtipoOc,
  type ArticuloBusqueda, type DatosProveedor, type ItemDragon, type OrdenCompra, type ProveedorDragon, type Variantes,
} from '@/lib/ordenesCompra'
import { generarPdfOc, nombreArchivoPdf } from '@/lib/ocPdf'
import { cuitConGuiones, leerFactura, type DatosFactura } from '@/lib/leerFactura'
import AltasProveedorOc from '@/components/AltasProveedorOc'

/* Alta / edición de una OC. Con «Esta OC va a Dragon» se habilita el pedido de compra
   (base, proveedor y artículos de Dragon) y el monto bruto pasa a ser el total con IVA. */

type Opcion<T> = { clave: string; valor: T; render: React.ReactNode }

/** Input con buscador (lista debajo, flechas + Enter). */
function Buscador<T>({ valor, onTexto, buscar, onElegir, placeholder, className }: {
  valor: string; onTexto: (t: string) => void; buscar: (t: string) => Promise<Opcion<T>[]>; onElegir: (v: T) => void
  placeholder?: string; className?: string
}) {
  const [res, setRes] = useState<Opcion<T>[]>([])
  const [abierto, setAbierto] = useState(false)
  const [act, setAct] = useState(0)
  const [cargando, setCargando] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  const ultimo = useRef('')
  useEffect(() => {
    const t = valor.trim()
    if (!abierto || t.length < 2) { setRes([]); return }
    ultimo.current = t
    setCargando(true)
    setFallo(null)
    const h = setTimeout(() => {
      void buscar(t).then((r) => { if (ultimo.current === t) { setRes(r); setAct(0) } }).catch((e: Error) => { setRes([]); setFallo(e.message) }).finally(() => setCargando(false))
    }, 250)
    return () => clearTimeout(h)
  }, [valor, abierto, buscar])
  const elegir = (o: Opcion<T>) => { onElegir(o.valor); setAbierto(false) }
  return (
    <div className="relative">
      <input value={valor} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onTexto(e.target.value); setAbierto(true) }}
        onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => {
          if (!abierto || !res.length) return
          if (e.key === 'ArrowDown') { setAct((a) => Math.min(a + 1, res.length - 1)); e.preventDefault() }
          if (e.key === 'ArrowUp') { setAct((a) => Math.max(a - 1, 0)); e.preventDefault() }
          if (e.key === 'Enter') { elegir(res[act]); e.preventDefault() }
        }}
        className={className ?? 'h-9 w-full rounded-xl border border-line bg-surface2 px-3 text-sm text-ink outline-none'} />
      {abierto && valor.trim().length >= 2 && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-72 w-max min-w-full max-w-[min(560px,85vw)] overflow-auto rounded-xl border border-line bg-[#14141b] shadow-2xl">
          {cargando && !res.length && <p className="p-2.5 text-xs text-sub">Buscando…</p>}
          {!cargando && fallo && <p className="p-2.5 text-xs text-red-300">{fallo}</p>}
          {!cargando && !fallo && !res.length && <p className="p-2.5 text-xs text-sub">Sin coincidencias</p>}
          {res.map((o, i) => (
            <button type="button" key={o.clave} onMouseDown={(e) => { e.preventDefault(); elegir(o) }}
              className={`block w-full px-3 py-2 text-left text-xs hover:bg-teal-500/10 ${i === act ? 'bg-teal-500/10' : ''}`}>{o.render}</button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Importe en pesos con centavos y coma (1234,56). Igual que el %: guarda el texto mientras se escribe para no perder la coma.
 *  Un punto se toma como coma; si se pega «1.234,56» se sacan los puntos de miles. Hasta 2 decimales. */
function InputImporte({ valor, onCambio, disabled, className }: { valor: number | null; onCambio: (v: number | null) => void; disabled?: boolean; className: string }) {
  const aTexto = (v: number | null) => (v == null ? '' : String(v).replace('.', ','))
  const aNumero = (t: string) => (t === '' || t === ',' ? null : Number(t.replace(',', '.')))
  const [txt, setTxt] = useState(() => aTexto(valor))
  useEffect(() => { setTxt((t) => (aNumero(t) === valor ? t : aTexto(valor))) }, [valor])
  return (
    <input value={txt} disabled={disabled} inputMode="decimal" placeholder="0" className={className}
      onChange={(e) => {
        let t = e.target.value.replace(/[^\d.,]/g, '')
        t = t.includes(',') ? t.replace(/\./g, '') : t.replace(/\./g, ',')
        if (!/^\d*(,\d{0,2})?$/.test(t)) return
        setTxt(t)
        onCambio(aNumero(t))
      }}
      onBlur={() => setTxt(aTexto(valor))} />
  )
}

/** % con decimales y coma (17,5). Guarda el texto mientras se escribe: si se convertía a número en cada tecla, «17,» volvía a «17». */
function InputPorcentaje({ valor, onCambio, disabled, className }: { valor: number; onCambio: (v: number) => void; disabled?: boolean; className: string }) {
  const aTexto = (v: number) => (v ? String(v).replace('.', ',') : '')
  const [txt, setTxt] = useState(() => aTexto(valor))
  // Si el valor cambia desde afuera (otro renglón, recarga), se muestra ese
  useEffect(() => { setTxt((t) => (Number(t.replace(',', '.')) || 0) === valor ? t : aTexto(valor)) }, [valor])
  return (
    <input value={txt} disabled={disabled} inputMode="decimal" placeholder="0" className={className}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,]/g, '').replace('.', ',')
        if (!/^\d{0,3}(,\d{0,4})?$/.test(t)) return
        const n = Math.min(Number(t.replace(',', '.')) || 0, 100)
        setTxt(n === 100 && t.length > 3 ? '100' : t)
        onCambio(n)
      }}
      onBlur={() => setTxt(aTexto(valor))} />
  )
}

/** Palabras de la factura -> subtipo del árbol de autorizadores ([texto, tipo, nombre del subtipo]) */
const REGLAS_SUBTIPO: Array<[RegExp, string, RegExp]> = [
  [/\b(FLETES?|ENV[IÍ]OS?|ENCOMIENDAS?|CORREO|OCA|ANDREANI|EPICK|CARGAS?|COURIER|TRANSPORTES?)\b/i, 'Servicios', /transporte/i],
  [/\bHONORARIOS?\b/i, 'Servicios', /honorario/i],
  [/\b(COMEX|DESPACHANTE|ADUANA)\b/i, 'Servicios', /comex/i],
  [/\bABONO\b/i, 'Servicios', /abono/i],
  [/\bESTAMPA(DO|DOS)?\b/i, 'Talleres', /estampa/i],
  [/\bLIMPIEZA\b/i, 'Servicios', /^limpieza$/i],
  [/\bREPARACI[OÓ]N(ES)?\b/i, 'Servicios', /mantenimiento/i],
  [/\b(MANTENIMIENTO|L[AÁ]MPARAS?)\b/i, 'Gastos', /mantenimiento/i],
  [/\b(LIBRER[IÍ]A|PAPELER[IÍ]A|RESMAS?)\b/i, 'Gastos', /librer/i],
  [/\bVI[AÁ]TICOS?\b/i, 'Gastos', /vi[aá]tico/i],
  [/\bVIDRIERAS?\b/i, 'Servicios', /vidriera/i],
  [/\bCONFECCI[OÓ]N\b/i, 'Talleres', /confecci/i],
  [/\b(PLANCHADO|TERMINADO)\b/i, 'Talleres', /terminado|planchado/i],
]
function subtipoPorTexto(texto: string, subtipos: SubtipoOc[]): SubtipoOc | null {
  for (const [re, tipo, nombre] of REGLAS_SUBTIPO) {
    if (!re.test(texto)) continue
    const s = subtipos.find((x) => x.tipo === tipo && nombre.test(x.nombre))
    if (s) return s
  }
  return null
}

const campoCls = 'h-9 w-full rounded-xl border border-line bg-surface2 px-3 text-sm text-ink outline-none'
const lbl = 'mb-1 block text-[10.5px] font-bold uppercase tracking-wide text-sub'

export default function FormOrdenCompra({ oc, enfocarDragon, nombreUsuario, onCerrar, onGuardada }: {
  oc: OrdenCompra | null; enfocarDragon?: boolean; nombreUsuario: string; onCerrar: () => void; onGuardada: (numero: number) => void
}) {
  const { can, isAdmin: esAdminHub } = useAuth()
  const isAdmin = esAdminHub || can('ordenes_compra.admin')
  const hoy = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
  /* Responsable de una OC nueva: el usuario que la crea. La cuenta del admin (se llama «admin») no es una persona:
     ahí queda vacío para que se escriba quién es el responsable. */
  const responsableInicial = isAdmin ? '' : nombreUsuario.trim().toUpperCase()
  /* Área de una OC nueva: la del usuario según sus permisos de área del menú (la primera, si tiene varias).
     El admin ve todas las áreas: ahí queda vacía para elegirla. */
  const areaInicial = isAdmin ? '' : AREA_POR_PERMISO.find(([permiso]) => can(permiso))?.[1] ?? ''
  const [f, setF] = useState(() => ({
    tipo: oc?.tipo ?? 'Producto',
    subtipo_id: oc?.subtipo_id ?? null as number | null,
    planificable: oc?.planificable ?? true,
    metodo: oc?.metodo ?? 'Sin anticipo',
    area: oc ? oc.area ?? '' : areaInicial,
    responsable: oc ? oc.responsable ?? '' : responsableInicial,
    responsable_legajo: oc?.responsable_legajo ?? '',
    proveedor: oc?.proveedor ?? '',
    proveedor_cuit: oc?.proveedor_cuit ?? '',
    contacto: oc?.contacto ?? '',
    telefono: oc?.telefono ?? '',
    mail: oc?.mail ?? '',
    observacion: oc?.observacion ?? '',
    fecha_compra: oc?.fecha_compra ?? hoy,
    fecha_entrega: oc?.fecha_entrega ?? '',
    forma_pago: oc?.forma_pago ?? 'Bancos',
    plazo: oc?.plazo ?? 'Transferencias',
    monto_bruto: oc?.monto_bruto != null ? String(oc.monto_bruto) : '',
    archivo_url: oc?.archivo_url ?? '',
    archivo_path: oc?.archivo_path ?? '',
    dragon: oc?.dragon ?? Boolean(enfocarDragon),
    dragon_base: oc?.dragon_base ?? 'INDOD',
    dragon_proveedor: oc?.dragon_proveedor ?? '',
    dragon_proveedor_nombre: oc?.dragon_proveedor_nombre ?? '',
    dragon_motivo: oc?.dragon_motivo ?? '',
    dragon_condicion: oc?.dragon_condicion ?? (PLAZO_A_CONDICION[oc?.plazo ?? ''] || 'PCF3'),
    dragon_lista: oc?.dragon_lista ?? 'LISTA0',
    dragon_descuento: Number(oc?.dragon_descuento ?? 0),
  }))
  const [items, setItems] = useState<ItemDragon[]>(oc?.dragon_items?.length ? oc.dragon_items : [{ articulo: '', color: '', talle: '', cantidad: 1, precio: 0 }])
  const [variantes, setVariantes] = useState<Record<string, Variantes | null>>({})
  const [provDragonTxt, setProvDragonTxt] = useState(oc?.dragon_proveedor ? `${oc.dragon_proveedor} — ${oc.dragon_proveedor_nombre ?? ''}` : '')
  const [guardando, setGuardando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [verJson, setVerJson] = useState(false)
  const [importando, setImportando] = useState(false)
  const [importe, setImporte] = useState<{ agregadas: number; sinPrecio: number; rechazadas: Array<{ linea: number; texto: string; motivo: string }> } | null>(null)
  const boxDragon = useRef<HTMLDivElement>(null)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const bloqueadoDragon = oc?.dragon_estado === 'ok' || oc?.dragon_estado === 'enviando' || oc?.dragon_estado === 'pendiente'

  // Si el perfil terminó de cargar después de abrir el formulario, el responsable se completa igual (si sigue vacío)
  useEffect(() => { if (!oc && responsableInicial) setF((x) => (x.responsable.trim() ? x : { ...x, responsable: responsableInicial })) }, [oc, responsableInicial])
  /* Responsable por legajo (tabla empleados): se elige por número o nombre. Lo que se ve es «legajo — nombre». */
  const textoResp = (legajo: string, nombre: string) => (legajo ? `${legajo} — ${nombre}` : nombre)
  const [respTxt, setRespTxt] = useState(() => textoResp(oc?.responsable_legajo ?? '', oc?.responsable ?? responsableInicial))
  // OC nueva: si el usuario tiene legajo cargado, arranca con el suyo
  useEffect(() => {
    if (oc || isAdmin) return
    void miLegajoOc().then((e) => {
      if (!e) return
      setF((x) => (x.responsable_legajo ? x : { ...x, responsable: e.nombre, responsable_legajo: e.legajo }))
      setRespTxt((t) => (t.trim() && t.trim().toUpperCase() !== responsableInicial ? t : textoResp(e.legajo, e.nombre)))
    }).catch(() => {})
  }, [oc, isAdmin, responsableInicial])
  useEffect(() => { if (!oc && responsableInicial && !f.responsable_legajo) setRespTxt((t) => t || responsableInicial) }, [oc, responsableInicial, f.responsable_legajo])
  const buscarResp = useMemo(() => async (t: string) => (await buscarEmpleadosOc(t)).map((e) => ({
    clave: e.legajo, valor: e,
    render: <><b className="tabular-nums text-ink">{e.legajo}</b> <span className="text-sub">— {e.nombre}</span></>,
  })), [])
  useEffect(() => { if (!oc && areaInicial) setF((x) => (x.area ? x : { ...x, area: areaInicial })) }, [oc, areaInicial])
  /** Subtipos del árbol de autorizadores (Autorizadores → «Quién autoriza cada tipo»). */
  const [subtipos, setSubtipos] = useState<SubtipoOc[]>([])
  useEffect(() => { void cargarSubtipos().then(setSubtipos).catch(() => setSubtipos([])) }, [])
  const subsDelTipo = subtipos.filter((x) => x.tipo === f.tipo)
  useEffect(() => { if (enfocarDragon) setTimeout(() => boxDragon.current?.scrollIntoView({ block: 'center' }), 100) }, [enfocarDragon])
  // Colores y talles de los artículos ya cargados
  useEffect(() => {
    for (const a of new Set(items.map((i) => i.articulo).filter(Boolean))) {
      if (!(a in variantes)) {
        setVariantes((v) => ({ ...v, [a]: null }))
        void variantesArticulo(a, f.dragon_base).then((r) => setVariantes((v) => ({ ...v, [a]: r })))
      }
    }
  }, [items, variantes, f.dragon_base])

  // Como Dragon: neto de cada renglón con su % de descuento, después el % general del pedido y el IVA
  const subtotal = totalItems(items)
  /** Totalizador de la grilla: renglones con artículo, artículos distintos y unidades */
  const cargados = items.filter((x) => x.articulo)
  const totArticulos = new Set(cargados.map((x) => x.articulo.toUpperCase())).size
  const totUnidades = cargados.reduce((a, x) => a + (Number(x.cantidad) || 0), 0)
  const descGeneral = Math.min(Math.max(Number(f.dragon_descuento) || 0, 0), 100)
  const montoDescGeneral = subtotal * descGeneral / 100
  const totalDragon = Math.round((subtotal - montoDescGeneral) * (1 + IVA) * 100) / 100
  const montoMostrado = f.dragon ? String(totalDragon) : f.monto_bruto

  const buscarProvOc = useMemo(() => async (t: string) => (await buscarProveedoresOc(t)).map((p) => ({
    clave: p.flexxus ? `flexxus:${p.flexxus}` : p.dragon ? `dragon:${p.dragon}` : `oc:${p.proveedor}`, valor: p,
    render: <span className="block">
      <span><b className="text-ink">{p.proveedor}</b>{p.fantasia && p.fantasia !== p.proveedor && <span className="ml-1.5 text-sub">({p.fantasia})</span>}
        {p.flexxus ? <span className="ml-2 rounded bg-lime-500/15 px-1.5 py-0.5 text-[10px] font-bold text-lime-300">Flexxus {p.flexxus}</span>
          : <span className="ml-2 rounded bg-surface2 px-1.5 py-0.5 text-[10px] text-sub">de OC anteriores</span>}
        {p.activo === false && <span className="ml-1.5 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-300">inactivo</span>}</span>
      <span className="block text-[11px] text-sub">{[p.proveedor_cuit && `CUIT ${p.proveedor_cuit}`, p.telefono && `Tel. ${p.telefono}`, p.mail, p.localidad].filter(Boolean).join(' · ') || 'sin datos'}</span>
    </span>,
  })), [])
  /** Proveedor elegido del maestro de Flexxus (para mostrar dirección, localidad y condición de IVA) */
  const [provFlexxus, setProvFlexxus] = useState<DatosProveedor | null>(null)
  /** Solicitud de alta en Flexxus de un proveedor nuevo (AltasProveedorOc) */
  const [pedirAlta, setPedirAlta] = useState(false)
  /** Completa CUIT, contacto, teléfono y mail que estén vacíos (lo que ya se cargó a mano no se pisa) */
  const completarContacto = (d: Partial<DatosProveedor> | null, soloSi?: string) => {
    if (!d) return
    setF((x) => soloSi !== undefined && x.proveedor !== soloSi ? x : ({
      ...x,
      proveedor_cuit: x.proveedor_cuit.trim() || d.proveedor_cuit || '',
      contacto: x.contacto.trim() || d.contacto || '',
      telefono: x.telefono.trim() || d.telefono || '',
      mail: x.mail.trim() || d.mail || '',
    }))
  }
  const elegirProveedor = (p: DatosProveedor) => {
    setProvFlexxus(p.flexxus ? p : null)
    if (p.flexxus) {
      // Elegido de Flexxus: sus datos reemplazan a los del proveedor anterior (lo que Flexxus no tiene queda como estaba)
      setF((x) => ({
        ...x, proveedor: p.proveedor,
        proveedor_cuit: p.proveedor_cuit || x.proveedor_cuit,
        contacto: p.contacto || x.contacto,
        telefono: p.telefono || x.telefono,
        mail: p.mail || x.mail,
      }))
    } else {
      setF((x) => ({ ...x, proveedor: p.proveedor }))
      completarContacto(p)
    }
    // Cambió el proveedor: el de Dragon se vuelve a corroborar con el CUIT nuevo
    if (!bloqueadoDragon) { setF((x) => ({ ...x, dragon_proveedor: '', dragon_proveedor_nombre: '' })); setProvDragonTxt('') }
    // Si falta algún dato: primero el historial de OC (por CUIT o nombre), después el maestro de Dragon.
    // completarContacto solo llena lo vacío, así que el historial tiene prioridad.
    if (!(p.proveedor_cuit && p.contacto && p.telefono && p.mail)) {
      void (async () => {
        completarContacto(await datosProveedorHistorial(p.proveedor, p.proveedor_cuit).catch(() => null), p.proveedor)
        completarContacto(await datosProveedorDragon(p.proveedor, p.proveedor_cuit).catch(() => null), p.proveedor)
      })()
    }
  }
  /* Con el tilde «Esta OC va a Dragon» se corrobora el proveedor de la OC contra el maestro de Dragon por CUIT:
     si hay uno solo se elige solo; si hay varios o ninguno, hay que elegir a mano el proveedor de Dragon. */
  type VerifDragon =
    | { estado: 'nada' } | { estado: 'buscando' } | { estado: 'auto'; codigo: string } | { estado: 'ok' } | { estado: 'sin_cuit' }
    | { estado: 'varios'; opciones: ProveedorDragon[] } | { estado: 'sin' } | { estado: 'distinto'; cuitDragon: string }
  const [verif, setVerif] = useState<VerifDragon>({ estado: 'nada' })
  useEffect(() => {
    if (!f.dragon || bloqueadoDragon) { setVerif({ estado: 'nada' }); return }
    let vivo = true
    const h = setTimeout(() => {
      void (async () => {
        if (f.dragon_proveedor) {
          const c = await cuitProveedorDragon(f.dragon_proveedor).catch(() => null)
          if (!vivo) return
          setVerif((v) => (v.estado === 'auto' && v.codigo === f.dragon_proveedor ? v
            : !c || !f.proveedor_cuit.trim() ? { estado: 'nada' }
            : mismoCuit(c, f.proveedor_cuit) ? { estado: 'ok' } : { estado: 'distinto', cuitDragon: c }))
          return
        }
        if (!f.proveedor_cuit.trim()) { setVerif({ estado: 'sin_cuit' }); return }
        setVerif({ estado: 'buscando' })
        const lista = await proveedoresDragonPorCuit(f.proveedor_cuit).catch(() => [] as ProveedorDragon[])
        if (!vivo) return
        if (lista.length === 1) {
          const p = lista[0]
          setProvDragonTxt(`${p.codigo} — ${p.nombre}`)
          setF((x) => (x.dragon_proveedor ? x : { ...x, dragon_proveedor: p.codigo, dragon_proveedor_nombre: p.nombre }))
          setVerif({ estado: 'auto', codigo: p.codigo })
        } else setVerif(lista.length ? { estado: 'varios', opciones: lista } : { estado: 'sin' })
      })()
    }, 400)
    return () => { vivo = false; clearTimeout(h) }
  }, [f.dragon, f.dragon_proveedor, f.proveedor_cuit, bloqueadoDragon])
  const elegirProvDragon = (p: ProveedorDragon) => {
    setProvDragonTxt(`${p.codigo} — ${p.nombre}`)
    setF((x) => ({ ...x, dragon_proveedor: p.codigo, dragon_proveedor_nombre: p.nombre }))
    void datosProveedorPorCodigo(p.codigo).then((d) => completarContacto(d)).catch(() => {})
  }
  const buscarProvDragon = useMemo(() => async (t: string) => (await buscarProveedoresDragon(t)).map((p) => ({
    clave: p.codigo, valor: p,
    render: <span><b className="mr-2 text-teal-300">{p.codigo}</b>{p.nombre}</span>,
  })), [])
  const buscarArt = useMemo(() => async (t: string) => (await buscarArticulos(t, f.dragon_base, f.dragon_lista)).map((a) => ({
    clave: a.articulo, valor: a,
    render: <span className="grid grid-cols-[90px_1fr_auto] gap-2"><b className="text-teal-300">{a.articulo}</b><span>{a.descripcion}</span><span className="text-sub">{a.proveedor}</span></span>,
  })), [f.dragon_base, f.dragon_lista])

  const setItem = (i: number, cambio: Partial<ItemDragon>) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...cambio } : x)))
  /** Completa con la lista de precios elegida los renglones que tienen precio 0 (los cargados a mano no se tocan) */
  const [trayendoPrecios, setTrayendoPrecios] = useState<string | null>(null)
  const traerPrecios = async () => {
    const codigos = [...new Set(items.filter((x) => x.articulo && !x.precio).map((x) => x.articulo))]
    if (!codigos.length) { setTrayendoPrecios('No hay renglones con precio 0'); return }
    setTrayendoPrecios('Buscando…')
    try {
      const precios = new Map((await datosArticulosDragon(codigos, f.dragon_base, f.dragon_lista)).map((a) => [a.articulo.toUpperCase(), a.precio ?? 0]))
      const faltan = codigos.filter((c) => !precios.get(c.toUpperCase())).length
      setItems((l) => l.map((x) => (x.articulo && !x.precio && precios.get(x.articulo.toUpperCase()) ? { ...x, precio: precios.get(x.articulo.toUpperCase()) ?? 0 } : x)))
      setTrayendoPrecios(faltan ? `${faltan} ${faltan === 1 ? 'artículo no tiene' : 'artículos no tienen'} precio en ${f.dragon_lista}` : null)
    } catch (e) {
      setTrayendoPrecios(e instanceof Error ? e.message : 'No se pudo consultar Dragon')
    }
  }
  const elegirArticulo = (i: number, a: ArticuloBusqueda) => {
    // El precio viene de la lista de precios elegida (PRECIOAR de Dragon); si no tiene, queda el que estaba
    setItem(i, { articulo: a.articulo, descripcion: a.descripcion, color: '', talle: '', ...(a.precio ? { precio: a.precio } : {}) })
    void variantesArticulo(a.articulo, f.dragon_base).then((r) => {
      setVariantes((v) => ({ ...v, [a.articulo]: r }))
      if (r) setItem(i, { color: r.colores[0]?.codigo ?? '', talle: r.talles[0] ?? '' })
    })
  }
  const todosLosTalles = (i: number) => {
    const it = items[i]
    const v = variantes[it.articulo]
    if (!v) return
    const faltan = v.talles.filter((t) => !items.some((x) => x.articulo === it.articulo && x.color === it.color && x.talle === t))
    setItems((l) => [...l.slice(0, i + 1), ...faltan.map((t) => ({ ...it, talle: t, cantidad: 0 })), ...l.slice(i + 1)])
  }

  /** Txt `CANTIDAD+ARTICULO%COLORTALLE`: el artículo tiene que existir en Dragon; color y talle se toman tal cual. Suma los repetidos y deja afuera (a la vista) lo que no se pudo leer. */
  const importarTxt = async (archivo: File | undefined) => {
    if (!archivo) return
    setImportando(true)
    setImporte(null)
    setError(null)
    try {
      const { lineas, malas } = leerTxtArticulos(await archivo.text())
      const rechazadas = malas.map((m) => ({ ...m, motivo: 'No tiene el formato 24+ARTICULO%02XXL' }))
      const datos = new Map((await datosArticulosDragon(lineas.map((l) => l.articulo), f.dragon_base, f.dragon_lista)).map((a) => [a.articulo.toUpperCase(), a]))
      const nuevos: ItemDragon[] = []
      for (const l of lineas) {
        const a = datos.get(l.articulo)
        if (!a) { rechazadas.push({ linea: l.linea, texto: l.texto, motivo: `El artículo no existe en ${f.dragon_base}` }); continue }
        // Color y talle se toman tal cual vienen en el txt aunque Dragon no los tenga (ej. talle 4.5)
        const sku = separarVariante(l.variante, a)
        nuevos.push({ articulo: a.articulo, descripcion: a.descripcion, color: sku.color, talle: sku.talle, cantidad: l.cantidad, precio: a.precio ?? 0 })
      }
      setVariantes((v) => ({ ...v, ...Object.fromEntries([...datos.values()].map((a) => [a.articulo, { colores: a.colores, talles: a.talles }])) }))
      setItems((actuales) => {
        const lista = actuales.filter((i) => i.articulo)
        for (const n of nuevos) {
          const igual = lista.findIndex((x) => x.articulo === n.articulo && x.color === n.color && x.talle === n.talle)
          if (igual >= 0) lista[igual] = { ...lista[igual], cantidad: lista[igual].cantidad + n.cantidad }
          else lista.push(n)
        }
        return lista.length ? lista : actuales
      })
      setImporte({ agregadas: nuevos.length, sinPrecio: nuevos.filter((n) => !n.precio).length, rechazadas: rechazadas.sort((x, y) => x.linea - y.linea) })
    } catch (e) {
      setError(`No se pudo importar el txt: ${(e as Error).message}`)
    } finally {
      setImportando(false)
    }
  }

  const payload = () => ({
    ...(oc ? { numero: oc.numero } : {}),
    ...f,
    monto_bruto: montoMostrado,
    dragon_items: f.dragon ? items.filter((i) => i.articulo && Number(i.cantidad) > 0).map((i) => ({ ...i, cantidad: Number(i.cantidad), precio: Number(i.precio), descuento: Number(i.descuento) || 0 })) : [],
    dragon_descuento: f.dragon ? descGeneral : 0,
  })

  const guardar = async (despues?: 'pedir' | 'dragon') => {
    if (subsDelTipo.length > 0 && f.subtipo_id == null) { setError(`Elegí el subtipo de ${f.tipo}: define a quién le llega la autorización.`); return }
    if (!f.fecha_compra || !f.fecha_entrega) { setError('Completá la fecha de compra y la fecha de entrega: sin las fechas no se puede guardar la OC.'); return }
    if (f.fecha_entrega < f.fecha_compra) { setError('La fecha de entrega no puede ser anterior a la fecha de compra.'); return }
    if (respTxt.trim() && !f.responsable) { setError('Elegí el responsable de la lista (por número de legajo o nombre).'); return }
    if (f.dragon && !bloqueadoDragon && !f.dragon_proveedor) {
      setError('La OC va a Dragon: elegí el proveedor de Dragon donde tiene que impactar (sección DragonFish).')
      boxDragon.current?.scrollIntoView({ block: 'center' })
      return
    }
    if (f.dragon && !bloqueadoDragon && !f.dragon_motivo) {
      setError('La OC va a Dragon: elegí el motivo (es obligatorio en Dragon).')
      boxDragon.current?.scrollIntoView({ block: 'center' })
      return
    }
    setGuardando(despues ?? 'guardar')
    setError(null)
    try {
      const n = await guardarOrden(payload())
      // Al guardar, la base la deja sola en cola para Dragon (sql/ordenes_compra_dragon_al_guardar.sql); si Dragon la había rechazado, se reintenta
      if (despues === 'dragon' || (f.dragon && oc?.dragon_estado === 'error' && !oc.cancelada_at)) await mandarADragon(n).catch((e) => { if (despues === 'dragon') throw e })
      if (despues === 'pedir') await pedirAutorizacion(n)
      onGuardada(n)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(null)
    }
  }

  /* Un solo botón principal según el estado de la OC (antes eran tres):
     sin autorizar → pide la autorización. Con tilde Dragon se crea en Dragon al guardarla, esté o no autorizada
     (desde 10/12/2026, sql/ordenes_compra_dragon_al_guardar.sql). «Solo guardar» queda como acción secundaria. */
  const pie = ((): { accion: 'guardar' | 'pedir' | 'dragon'; texto: string; ayuda: string } => {
    const enDragon = f.dragon && !bloqueadoDragon ? ' Al guardarla se crea en Dragon (no espera la autorización).' : ''
    if (oc?.cancelada_at) return { accion: 'guardar', texto: 'Guardar OC', ayuda: 'La OC está cancelada. Los cambios quedan en el historial.' }
    if (oc?.pasos?.autor) {
      if (f.dragon && !bloqueadoDragon) {
        return {
          accion: 'dragon', texto: oc.dragon_estado === 'error' ? 'Guardar y reintentar en Dragon' : 'Guardar y crear en Dragon',
          ayuda: `Autorizada por ${oc.pasos.autor.por ?? '—'}. Se manda a Dragon por el puente en menos de 1 minuto.`,
        }
      }
      return { accion: 'guardar', texto: 'Guardar OC', ayuda: oc.dragon_estado === 'ok' ? 'Ya está creada en Dragon. Los cambios quedan en el historial.' : 'Ya está autorizada. Los cambios quedan en el historial.' }
    }
    if (oc?.compra_pedida_at && !oc.pasos?.acomp && !oc.pedida_at) {
      return { accion: 'guardar', texto: 'Guardar OC', ayuda: `Autorización de compra pedida${oc.compra_pedida_a?.length ? ` a ${oc.compra_pedida_a.join(', ')}` : ''}; después se pide sola la financiera.${enDragon}` }
    }
    if (f.area === 'Compras' && !oc?.pasos?.acomp && !oc?.importada) {
      return { accion: 'pedir', texto: 'Guardar y pedir autorización', ayuda: `OC de Compras: primero le llega la autorización de compra al autorizador de compra por Telegram y, cuando la da, la financiera.${enDragon} «Solo guardar» la deja sin avisar.` }
    }
    if (oc?.pedida_at) {
      return { accion: 'guardar', texto: 'Guardar OC', ayuda: `Autorización pedida${oc.pedida_a?.length ? ` a ${oc.pedida_a.join(', ')}` : ''}.${enDragon}` }
    }
    return { accion: 'pedir', texto: 'Guardar y pedir autorización', ayuda: `Le avisa al autorizador por Telegram.${enDragon} «Solo guardar» la deja sin avisar.` }
  })()

  const subir = async (archivo: File | undefined) => {
    if (!archivo) return
    setGuardando('archivo')
    void autocompletar(archivo)
    try {
      set('archivo_path', await subirArchivo(oc ? String(oc.numero) : `nueva-${Date.now()}`, archivo))
    } catch (e) {
      setError(`No se pudo subir el archivo: ${(e as Error).message}`)
    } finally {
      setGuardando(null)
    }
  }

  /** Lee la factura subida (texto del PDF o QR de ARCA) y completa los campos que están vacíos. */
  const [lectura, setLectura] = useState<{ estado: 'leyendo' } | { estado: 'nada' } | { estado: 'ok'; d: DatosFactura; campos: string[] } | null>(null)
  const autocompletar = async (archivo: File) => {
    setLectura({ estado: 'leyendo' })
    try {
      const d = await leerFactura(archivo)
      if (!d) { setLectura({ estado: 'nada' }); return }
      const cuit = d.cuit ? cuitConGuiones(d.cuit) : ''
      const nombreFactura = d.razonSocial ?? d.nombreFantasia ?? ''
      // Con el CUIT se busca el proveedor en las OC anteriores y en el maestro de Dragon (nombre y contacto como ya se usan)
      const [hist, dragon] = d.cuit
        ? await Promise.all([datosProveedorHistorial(nombreFactura, d.cuit).catch(() => null), datosProveedorDragon(nombreFactura, d.cuit).catch(() => null)])
        : [null, null]
      const delHist = hist && hist.proveedor_cuit === cuit ? hist : null
      const deDragon = dragon && dragon.proveedor_cuit === cuit ? dragon : null
      const nombre = delHist?.proveedor ?? deDragon?.proveedor ?? nombreFactura
      const comprobante = [d.tipo ? d.tipo.charAt(0) + d.tipo.slice(1).toLowerCase() : 'Factura', d.letra, d.puntoVenta && d.numero ? `${d.puntoVenta}-${d.numero}` : null].filter(Boolean).join(' ')
      const enMoneda = d.moneda && d.moneda !== 'PES' && d.total != null
        ? ` (${d.moneda} ${d.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}${d.cotizacion ? ` a TC ${d.cotizacion.toLocaleString('es-AR')}` : ''})` : ''
      const obs = [d.detalle, `${comprobante}${d.nombreFantasia && d.nombreFantasia !== nombre ? ` de ${d.nombreFantasia}` : ''}${enMoneda}`].filter(Boolean).join(' — ')
      const campos: string[] = []
      setF((x) => {
        const n = { ...x }
        const poner = <K extends keyof typeof x>(k: K, v: (typeof x)[K] | null | undefined, etiqueta: string, pisar = false) => {
          if (v == null || v === '') return
          const actual = x[k]
          if (!pisar && typeof actual === 'string' && actual.trim()) return
          n[k] = v
          campos.push(etiqueta)
        }
        poner('proveedor', nombre, 'Razón social')
        poner('proveedor_cuit', cuit, 'CUIT')
        poner('contacto', delHist?.contacto ?? deDragon?.contacto, 'Contacto')
        poner('telefono', delHist?.telefono ?? deDragon?.telefono, 'Teléfono')
        poner('mail', delHist?.mail ?? deDragon?.mail, 'Mail')
        // La fecha de compra arranca en hoy: si no la cambiaron, va la de la factura
        poner('fecha_compra', d.fecha, 'Fecha de compra', x.fecha_compra === hoy)
        if (!x.dragon) poner('monto_bruto', d.totalPesos != null ? String(d.totalPesos) : null, 'Monto bruto')
        poner('observacion', obs, 'Observación')
        // Tipo y subtipo por lo que dice la factura (solo si todavía no eligieron subtipo)
        const sub = x.subtipo_id == null ? subtipoPorTexto(`${d.detalle ?? ''} ${d.nombreFantasia ?? ''}`, subtipos) : null
        if (sub) {
          n.tipo = sub.tipo as typeof x.tipo
          n.subtipo_id = sub.id
          if (sub.tipo === 'Servicios') n.planificable = true
          if (sub.tipo === 'Talleres') { n.planificable = true; n.metodo = 'Sin anticipo' }
          campos.push(`Tipo (${sub.tipo} · ${sub.nombre})`)
        }
        if (x.dragon && !x.dragon_proveedor && deDragon?.dragon) {
          n.dragon_proveedor = deDragon.dragon
          n.dragon_proveedor_nombre = deDragon.proveedor
          campos.push('Proveedor en Dragon')
        }
        return n
      })
      if (f.dragon && !f.dragon_proveedor && deDragon?.dragon) setProvDragonTxt(`${deDragon.dragon} — ${deDragon.proveedor}`)
      setLectura({ estado: 'ok', d, campos })
    } catch {
      setLectura({ estado: 'nada' })
    }
  }

  /** PDF del pedido con el formato de Dragon: se descarga y queda subido como archivo de la OC */
  const puedePdf = f.dragon && cargados.some((x) => Number(x.cantidad) > 0)
  const [pdfGenerado, setPdfGenerado] = useState<string | null>(null)
  const generarPdf = async () => {
    setGuardando('pdf')
    setError(null)
    try {
      const datos = {
        numero: oc?.numero ?? null, proveedor: f.dragon_proveedor_nombre || f.proveedor, proveedor_cuit: f.proveedor_cuit, contacto: f.contacto,
        telefono: f.telefono, mail: f.mail, fecha_compra: f.fecha_compra, fecha_entrega: f.fecha_entrega, base: f.dragon_base,
        condicion: f.dragon_condicion, motivo: f.dragon_motivo, observacion: f.observacion, descuentoGeneral: descGeneral, items, variantes,
      }
      const blob = await generarPdfOc(datos)
      const nombre = nombreArchivoPdf(datos)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nombre
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      const path = await subirArchivo(oc ? String(oc.numero) : `nueva-${Date.now()}`, new File([blob], nombre, { type: 'application/pdf' }))
      set('archivo_path', path)
      setPdfGenerado(path)
    } catch (e) {
      setError(`No se pudo generar el PDF: ${(e as Error).message}`)
    } finally {
      setGuardando(null)
    }
  }

  const seg = (opciones: string[], valor: string, cambiar: (v: string) => void, deshabilitado = false) => (
    <div className="flex flex-wrap gap-1.5">
      {opciones.map((o) => (
        <button type="button" key={o} disabled={deshabilitado} onClick={() => cambiar(o)}
          className={`h-9 rounded-xl border px-3 text-sm font-semibold transition disabled:opacity-50 ${valor === o ? 'border-lime-500 bg-lime-500/15 text-lime-200' : 'border-line bg-surface2 text-sub'}`}>{o}</button>
      ))}
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="max-h-[calc(100vh-24px)] w-full overflow-auto rounded-3xl border border-line bg-[#0c0c11] shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-lg font-bold text-ink">
            {oc ? `Editar OC N° ${oc.numero}` : 'Nueva orden de compra'}
            {!oc && <span className="ml-2 rounded-full border border-lime-400/40 px-2 py-0.5 text-xs text-lime-300">N° automático</span>}
          </h2>
          <button onClick={onCerrar} className="rounded-lg border border-line p-1.5 text-sub hover:bg-surface2" aria-label="Cerrar"><X size={16} /></button>
        </div>

        <div className="grid gap-x-4 gap-y-3 px-5 py-4 sm:grid-cols-2">
          {/* Cargar la factura o presupuesto: queda como archivo de la OC y completa los datos que encuentre */}
          <div className="sm:col-span-2">
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void subir(e.dataTransfer.files?.[0]) }}
              className={`flex cursor-pointer items-center gap-3 rounded-2xl border border-dashed px-4 py-3 transition ${lectura?.estado === 'ok' ? 'border-lime-500/50 bg-lime-500/5' : 'border-teal-500/50 bg-teal-500/5 hover:bg-teal-500/10'}`}>
              {lectura?.estado === 'leyendo' ? <Loader2 size={20} className="shrink-0 animate-spin text-teal-300" /> : <ScanText size={20} className="shrink-0 text-teal-300" />}
              <span className="min-w-0 flex-1">
                <b className="block text-sm text-ink">{lectura?.estado === 'leyendo' ? 'Leyendo el archivo…' : f.archivo_path ? 'Cargar otra factura' : 'Cargar factura o presupuesto'}</b>
                <span className="block text-xs text-sub">PDF o foto. Queda como archivo de la OC y se completan solos el proveedor, CUIT, fecha, monto y qué se compra.</span>
              </span>
              <input type="file" className="hidden" accept="application/pdf,image/*" onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            {lectura?.estado === 'nada' && <p className="mt-1.5 text-xs text-amber-300">No se encontraron datos de factura en el archivo (igual quedó subido). Completá los campos a mano.</p>}
            {lectura?.estado === 'ok' && (
              <div className="mt-1.5 rounded-xl border border-lime-500/30 bg-lime-500/5 p-2.5 text-xs text-lime-100">
                <div className="flex items-start justify-between gap-2">
                  <p>
                    <b>Leído{lectura.d.origen === 'qr' ? ' del QR de ARCA' : ''}:</b>{' '}
                    {[lectura.d.tipo && `${lectura.d.tipo} ${lectura.d.letra ?? ''}`.trim(), lectura.d.puntoVenta && lectura.d.numero && `N° ${lectura.d.puntoVenta}-${lectura.d.numero}`,
                      lectura.d.razonSocial ?? lectura.d.nombreFantasia, lectura.d.cuit && `CUIT ${cuitConGuiones(lectura.d.cuit)}`,
                      lectura.d.total != null && `${lectura.d.moneda === 'PES' ? '$' : lectura.d.moneda} ${lectura.d.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`,
                      lectura.d.moneda !== 'PES' && lectura.d.totalPesos != null && `= ${pesos(lectura.d.totalPesos)}`,
                      lectura.d.condicionVenta].filter(Boolean).join(' · ')}
                  </p>
                  <button type="button" onClick={() => setLectura(null)} className="shrink-0 opacity-70 hover:opacity-100" aria-label="Cerrar aviso"><X size={13} /></button>
                </div>
                <p className="mt-1 text-lime-300/90">{lectura.campos.length ? `Completado: ${[...new Set(lectura.campos)].join(', ')}. Revisalo antes de guardar.` : 'Los campos ya estaban cargados: no se cambió nada.'}</p>
              </div>
            )}
          </div>
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Qué se compra</p>
          <div className="sm:col-span-2"><span className={lbl}>Tipo de compra</span>
            {seg([...TIPOS], f.tipo, (v) => setF((x) => ({ ...x, tipo: v as typeof x.tipo, subtipo_id: v === x.tipo ? x.subtipo_id : null, ...(v === 'Talleres' ? { planificable: true, metodo: 'Sin anticipo' as const } : v === 'Servicios' ? { planificable: true } : {}) })))}</div>
          {(subsDelTipo.length > 0 || f.subtipo_id != null) && (
            <div className="sm:col-span-2"><span className={lbl}>Subtipo{subsDelTipo.length > 0 && ' *'}</span>
              {/* Botones en vez de <select>: la lista nativa del navegador se veía sin letra (06/11/2026) */}
              <div className={`flex flex-wrap gap-1.5 rounded-xl ${subsDelTipo.length > 0 && f.subtipo_id == null ? 'ring-1 ring-amber-500/60 p-1' : ''}`} role="radiogroup" aria-label="Subtipo">
                {subsDelTipo.map((x) => (
                  <button type="button" key={x.id} role="radio" aria-checked={f.subtipo_id === x.id} onClick={() => set('subtipo_id', x.id)}
                    className={`h-9 rounded-xl border px-3 text-sm font-semibold transition ${f.subtipo_id === x.id ? 'border-lime-500 bg-lime-500/15 text-lime-200' : 'border-line bg-surface2 text-sub hover:text-ink'}`}>{x.nombre}</button>
                ))}
                {f.subtipo_id != null && !subsDelTipo.some((x) => x.id === f.subtipo_id) && (
                  <span className="inline-flex h-9 items-center rounded-xl border border-lime-500 bg-lime-500/15 px-3 text-sm font-semibold text-lime-200">Subtipo anterior (ya no está en la lista)</span>
                )}
              </div>
              <p className="mt-1 text-xs text-sub">Define a quién le llega el pedido de autorización.</p></div>
          )}
          <div><span className={lbl}>Planificable</span>
            {seg(['Sí', 'No'], f.planificable ? 'Sí' : 'No', (v) => set('planificable', v === 'Sí'), f.tipo === 'Servicios' || f.tipo === 'Talleres')}
            <p className={`mt-1 text-xs ${f.planificable ? 'text-lime-300' : 'text-sub'}`}>{f.planificable ? 'Se envía OC formal al proveedor.' : 'No se envía OC formal.'}</p></div>
          <div><span className={lbl}>Método</span>
            {seg(['Sin anticipo', 'Con anticipo', 'Compra directa'], f.metodo, (v) => set('metodo', v as typeof f.metodo), f.tipo === 'Talleres')}
            <p className="mt-1 text-xs text-sub">{f.metodo === 'Sin anticipo' ? 'Se paga después de recibir la factura.' : f.metodo === 'Con anticipo' ? 'Se paga antes de recibir la factura.' : 'Primero se compra y después se pasa el comprobante.'}</p></div>
          <div className="sm:col-span-2"><span className={lbl}>Observación (qué se compra)</span>
            <textarea value={f.observacion} onChange={(e) => set('observacion', e.target.value)} className="min-h-[60px] w-full rounded-xl border border-line bg-surface2 p-2.5 text-sm text-ink outline-none"
              placeholder="Ej.: PROCESO DE CONFECCIÓN PO5008 CF265730 // Vidrieras octubre" /></div>
          <div><span className={lbl}>Responsable (legajo)</span>
            <Buscador<EmpleadoOc> valor={respTxt} buscar={buscarResp} placeholder="N° de legajo o nombre…"
              onTexto={(t) => { setRespTxt(t); setF((x) => ({ ...x, responsable: '', responsable_legajo: '' })) }}
              onElegir={(e) => { setRespTxt(textoResp(e.legajo, e.nombre)); setF((x) => ({ ...x, responsable: e.nombre, responsable_legajo: e.legajo })) }} />
            {!f.responsable_legajo && respTxt.trim() && !f.responsable && <p className="mt-1 text-xs text-amber-300">Elegilo de la lista</p>}
            {!f.responsable_legajo && f.responsable && <p className="mt-1 text-xs text-sub">Sin legajo: buscalo para asignarlo</p>}</div>
          <div><span className={lbl}>Área</span>
            <select value={f.area} onChange={(e) => set('area', e.target.value)} className={campoCls}>
              <option value="">—</option>{AREAS.map((a) => <option key={a}>{a}</option>)}
            </select></div>

          <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Proveedor</p>
          <div className="sm:col-span-2"><span className={lbl}>Razón social</span>
            <Buscador valor={f.proveedor} onTexto={(t) => set('proveedor', t)} buscar={buscarProvOc} placeholder="Buscá en los proveedores de Flexxus por nombre, fantasía o CUIT"
              onElegir={elegirProveedor} />
            {!(provFlexxus && provFlexxus.proveedor === f.proveedor) && (
              <p className="mt-1 text-xs text-sub">¿No está en Flexxus?{' '}
                <button type="button" onClick={() => setPedirAlta(true)} className="font-semibold text-sky-400 hover:underline">Solicitar alta en Flexxus</button></p>)}
            {provFlexxus && provFlexxus.proveedor === f.proveedor && (
              <p className="mt-1 text-xs text-sub"><span className="font-bold text-lime-300">Flexxus {provFlexxus.flexxus}</span>
                {[provFlexxus.fantasia && provFlexxus.fantasia !== provFlexxus.proveedor && provFlexxus.fantasia, provFlexxus.direccion, provFlexxus.localidad,
                  provFlexxus.condicion_iva && `IVA ${provFlexxus.condicion_iva}`].filter(Boolean).map((t) => ` · ${t}`).join('')}
                {provFlexxus.activo === false && <span className="ml-1 text-red-300">· inactivo en Flexxus</span>}</p>)}</div>
          <div><span className={lbl}>CUIT</span><input value={f.proveedor_cuit} onChange={(e) => set('proveedor_cuit', e.target.value)} className={campoCls} /></div>
          <div><span className={lbl}>Contacto</span><input value={f.contacto} onChange={(e) => set('contacto', e.target.value)} className={campoCls} /></div>
          <div><span className={lbl}>Teléfono</span><input value={f.telefono} onChange={(e) => set('telefono', e.target.value)} className={campoCls} /></div>
          <div><span className={lbl}>Mail de ventas</span><input value={f.mail} onChange={(e) => set('mail', e.target.value)} className={campoCls} /></div>

          <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-lime-400 sm:col-span-2">Fechas, pago y monto</p>
          <div><span className={lbl}>Fecha de compra</span><input type="date" value={f.fecha_compra} onChange={(e) => set('fecha_compra', e.target.value)} className={campoCls} /></div>
          <div><span className={lbl}>Fecha de entrega *</span><input type="date" required value={f.fecha_entrega} onChange={(e) => set('fecha_entrega', e.target.value)} className={campoCls} /></div>
          <div><span className={lbl}>Forma de pago</span>
            <select value={f.forma_pago} onChange={(e) => setF((x) => ({ ...x, forma_pago: e.target.value, plazo: PLAZOS[e.target.value]?.[0] ?? '' }))} className={campoCls}>
              {Object.keys(PLAZOS).map((p) => <option key={p}>{p}</option>)}
            </select></div>
          <div><span className={lbl}>Plazo</span>
            <select value={f.plazo} onChange={(e) => setF((x) => ({ ...x, plazo: e.target.value, dragon_condicion: PLAZO_A_CONDICION[e.target.value] ?? x.dragon_condicion }))} className={campoCls}>
              {(PLAZOS[f.forma_pago] ?? []).concat(PLAZOS[f.forma_pago]?.includes(f.plazo) || !f.plazo ? [] : [f.plazo]).map((p) => <option key={p}>{p}</option>)}
            </select></div>
          <div><span className={lbl}>Monto bruto ($)</span>
            {f.dragon
              ? <input value={pesos(totalDragon)} readOnly inputMode="decimal" className={`${campoCls} opacity-75`} />
              : <InputImporte valor={f.monto_bruto === '' || isNaN(Number(f.monto_bruto)) ? null : Number(f.monto_bruto)}
                  onCambio={(v) => set('monto_bruto', v == null ? '' : String(v))} className={campoCls} />}
            {f.dragon && <p className="mt-1 text-xs text-lime-300">Lo trae del total de Dragon (con IVA). Se actualiza al cambiar los artículos.</p>}</div>
          <div><span className={lbl}>Archivo (presupuesto, PDF o foto)</span>
            <div className="flex gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-surface2 px-3 text-sm text-ink hover:bg-line">
                {guardando === 'archivo' ? <Loader2 size={14} className="animate-spin" /> : <Paperclip size={14} />} {f.archivo_path ? 'Cambiar' : 'Subir'}
                <input type="file" className="hidden" accept="application/pdf,image/*,.xlsx,.xls" onChange={(e) => void subir(e.target.files?.[0])} />
              </label>
              <button type="button" disabled={!!guardando || !puedePdf} onClick={() => void generarPdf()}
                title={puedePdf ? 'Arma el PDF del pedido de compra como el de Dragon, lo descarga y lo deja como archivo de la OC' : 'Tildá «Esta OC va a Dragon» y cargá los artículos'}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-teal-500/40 bg-surface2 px-3 text-sm text-teal-200 hover:bg-line disabled:opacity-50">
                {guardando === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Generar PDF
              </button>
              <input value={f.archivo_url} onChange={(e) => set('archivo_url', e.target.value)} placeholder="…o pegá el enlace de Drive" className={campoCls} />
            </div>
            {f.archivo_path && <p className="mt-1 text-xs text-lime-300">✓ {pdfGenerado && f.archivo_path === pdfGenerado ? 'PDF generado y subido' : 'Archivo subido'}</p>}
            {!puedePdf && <p className="mt-1 text-xs text-sub">«Generar PDF» arma el pedido como Dragon con los artículos de abajo.</p>}</div>

          {/* ---- Dragon ---- */}
          <p className="mt-2 border-t border-line pt-3 text-[10.5px] font-bold uppercase tracking-wide text-teal-300 sm:col-span-2">DragonFish</p>
          <label className="flex items-center gap-2.5 rounded-xl border border-teal-500/35 px-3 py-2.5 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.dragon} disabled={bloqueadoDragon} onChange={(e) => set('dragon', e.target.checked)} className="h-4 w-4 accent-teal-500" />
            <b className="text-teal-200">Esta OC va a Dragon</b>
            <span className="text-xs text-sub">— habilita el pedido de compra (base, proveedor, motivo, condición y artículos)</span>
          </label>
          {f.dragon && (
            <div ref={boxDragon} className="flex flex-col gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 p-3 sm:col-span-2">
              {bloqueadoDragon && <p className="text-xs text-teal-200">Ya se mandó a Dragon: los datos del pedido no se pueden cambiar.</p>}
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2"><span className={lbl}>Base de Dragon</span>
                  <select value={f.dragon_base} disabled={bloqueadoDragon} onChange={(e) => set('dragon_base', e.target.value)} className={campoCls}>
                    {BASES_DRAGON.map((b) => <option key={b.codigo} value={b.codigo} disabled={!b.activa}>{b.nombre}</option>)}
                  </select></div>
                <div><span className={lbl}>N° en Dragon</span><input value={oc ? `X-0164-${oc.numero}` : 'El mismo de la OC'} disabled className={campoCls} /></div>
                <div><span className={lbl}>Lista de precios</span>
                  <select value={f.dragon_lista} disabled={bloqueadoDragon} onChange={(e) => set('dragon_lista', e.target.value)} className={campoCls}>
                    {LISTAS_DRAGON.map(([c, d]) => <option key={c} value={c}>{c} · {d}</option>)}
                  </select></div>
                <div><span className={lbl}>% Descuento general</span>
                  <InputPorcentaje valor={f.dragon_descuento} disabled={bloqueadoDragon} onCambio={(v) => set('dragon_descuento', v)} className={campoCls} />
                  <p className="mt-1 text-xs text-sub">Sobre el total del pedido. Cada artículo puede tener además su «% Desc.».</p></div>
                <div className="sm:col-span-2"><span className={lbl}>Proveedor en Dragon *</span>
                  <Buscador<ProveedorDragon> valor={provDragonTxt} buscar={buscarProvDragon} placeholder="Buscá por código o nombre…"
                    onTexto={(t) => { setProvDragonTxt(t); setF((x) => ({ ...x, dragon_proveedor: '', dragon_proveedor_nombre: '' })) }}
                    onElegir={elegirProvDragon} />
                  {!bloqueadoDragon && verif.estado === 'buscando' && <p className="mt-1 text-xs text-sub">Buscando el CUIT en Dragon…</p>}
                  {!bloqueadoDragon && verif.estado === 'auto' && f.dragon_proveedor && <p className="mt-1 text-xs text-lime-300">✓ Encontrado en Dragon por el CUIT {f.proveedor_cuit}</p>}
                  {!bloqueadoDragon && verif.estado === 'ok' && <p className="mt-1 text-xs text-lime-300">✓ Coincide el CUIT con Dragon</p>}
                  {!bloqueadoDragon && verif.estado === 'distinto' && <p className="mt-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">
                    Ojo: en Dragon este proveedor tiene CUIT {verif.cuitDragon} y la OC dice {f.proveedor_cuit}. Revisá que sea el correcto.</p>}
                  {!f.dragon_proveedor && !bloqueadoDragon && verif.estado === 'varios' && (
                    <div className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
                      Hay {verif.opciones.length} proveedores en Dragon con el CUIT {f.proveedor_cuit}. Elegí en cuál tiene que impactar:
                      <div className="mt-1.5 flex flex-wrap gap-1.5">{verif.opciones.map((p) => (
                        <button key={p.codigo} type="button" onClick={() => elegirProvDragon(p)} className="rounded-lg border border-teal-500/40 bg-surface2 px-2 py-1 text-teal-200 hover:bg-line">
                          <b>{p.codigo}</b> — {p.nombre}</button>))}</div>
                    </div>)}
                  {!f.dragon_proveedor && !bloqueadoDragon && (verif.estado === 'sin' || verif.estado === 'sin_cuit') && (
                    <p className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">
                      {verif.estado === 'sin' ? <>No hay ningún proveedor en Dragon con el CUIT {f.proveedor_cuit}{f.proveedor && <> («{f.proveedor}»)</>}.</> : <>La OC no tiene CUIT para buscar el proveedor en Dragon.</>}
                      {' '}Buscá y elegí arriba el proveedor de Dragon donde tiene que impactar la OC.</p>)}
                  {!f.dragon_proveedor && provDragonTxt && verif.estado !== 'sin' && verif.estado !== 'sin_cuit' && <p className="mt-1 text-xs text-amber-300">Elegilo de la lista</p>}</div>
                <div><span className={lbl}>Motivo *</span>
                  <select value={f.dragon_motivo} disabled={bloqueadoDragon} onChange={(e) => set('dragon_motivo', e.target.value)} className={`${campoCls} ${!f.dragon_motivo ? 'border-amber-500/60' : ''}`}>
                    <option value="">— elegí el motivo —</option>
                    {MOTIVOS_DRAGON.map(([c, d]) => <option key={c} value={c}>{c} · {d}</option>)}
                  </select></div>
                <div><span className={lbl}>Condición de pago</span>
                  <select value={f.dragon_condicion} disabled={bloqueadoDragon} onChange={(e) => set('dragon_condicion', e.target.value)} className={campoCls}>
                    {CONDICIONES_DRAGON.map(([c, d]) => <option key={c} value={c}>{c} · {d}</option>)}
                  </select></div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-xs">
                  <thead><tr className="text-left text-[10px] uppercase tracking-wide text-sub">
                    <th className="p-1.5">Artículo</th><th className="p-1.5">Descripción</th><th className="w-[110px] p-1.5">Color</th><th className="w-[80px] p-1.5">Talle</th>
                    <th className="w-[80px] p-1.5">Cantidad</th><th className="w-[100px] p-1.5">Precio</th><th className="w-[70px] p-1.5">% Desc.</th><th className="w-[100px] p-1.5 text-right">Monto</th><th className="w-[90px]" />
                  </tr></thead>
                  <tbody>
                    {items.map((it, i) => {
                      const v = variantes[it.articulo]
                      return (
                        <tr key={i} className="border-t border-line align-top">
                          <td className="w-[150px] p-1">
                            {bloqueadoDragon ? <b>{it.articulo}</b> : (
                              <Buscador<ArticuloBusqueda> valor={it.articulo} buscar={buscarArt} placeholder="Código, nombre…"
                                className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink outline-none"
                                onTexto={(t) => setItem(i, { articulo: t.toUpperCase(), descripcion: '' })} onElegir={(a) => elegirArticulo(i, a)} />
                            )}
                          </td>
                          <td className="p-1.5 text-sub">{it.descripcion}</td>
                          <td className="p-1">
                            {/* Libre: sugiere los colores de Dragon pero acepta cualquiera */}
                            <input value={it.color} disabled={bloqueadoDragon} list={v?.colores.length ? `oc-colores-${i}` : undefined}
                              onChange={(e) => setItem(i, { color: e.target.value.toUpperCase() })} className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
                            {v?.colores.length ? <datalist id={`oc-colores-${i}`}>{v.colores.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}</datalist> : null}
                          </td>
                          <td className="p-1">
                            <input value={it.talle} disabled={bloqueadoDragon} list={v?.talles.length ? `oc-talles-${i}` : undefined}
                              onChange={(e) => setItem(i, { talle: e.target.value.toUpperCase() })} className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" />
                            {v?.talles.length ? <datalist id={`oc-talles-${i}`}>{v.talles.map((t) => <option key={t} value={t} />)}</datalist> : null}
                          </td>
                          <td className="p-1"><input value={it.cantidad} disabled={bloqueadoDragon} inputMode="numeric" onChange={(e) => setItem(i, { cantidad: Number(e.target.value) || 0 })} className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" /></td>
                          <td className="p-1"><InputImporte valor={it.precio || null} disabled={bloqueadoDragon} onCambio={(v) => setItem(i, { precio: v ?? 0 })} className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" /></td>
                          <td className="p-1"><InputPorcentaje valor={it.descuento ?? 0} disabled={bloqueadoDragon} onCambio={(v) => setItem(i, { descuento: v })} className="h-8 w-full rounded-lg border border-line bg-surface2 px-2 text-xs text-ink" /></td>
                          <td className="p-1.5 text-right tabular-nums">{pesos(netoItem(it))}</td>
                          <td className="p-1 text-right">
                            {!bloqueadoDragon && (
                              <span className="inline-flex gap-1">
                                {v?.talles.length ? <button type="button" onClick={() => todosLosTalles(i)} title="Una línea por cada talle de este color" className="rounded-md border border-line px-1.5 py-1 text-[10.5px] text-sub hover:text-ink">talles</button> : null}
                                <button type="button" onClick={() => setItems((l) => l.length > 1 ? l.filter((_, j) => j !== i) : l)} className="rounded-md border border-line p-1 text-sub hover:text-red-300" aria-label="Quitar"><Trash2 size={12} /></button>
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  {cargados.length > 0 && (
                    <tfoot><tr className="border-t border-line text-sub">
                      <td colSpan={4} className="p-1.5 font-semibold text-ink">Total · {totArticulos} {totArticulos === 1 ? 'artículo' : 'artículos'} · {cargados.length} {cargados.length === 1 ? 'renglón' : 'renglones'}</td>
                      <td className="p-1.5 font-bold tabular-nums text-ink">{totUnidades.toLocaleString('es-AR')} u.</td>
                      <td colSpan={2} />
                      <td className="p-1.5 text-right font-bold tabular-nums text-ink">{pesos(subtotal)}</td>
                      <td />
                    </tr></tfoot>
                  )}
                </table>
              </div>
              <div className="flex flex-wrap items-start gap-3">
                {!bloqueadoDragon && (
                  <button type="button" onClick={() => setItems((l) => [...l, { articulo: '', color: '', talle: '', cantidad: 1, precio: l[l.length - 1]?.precio ?? 0 }])}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-surface2"><Plus size={13} /> Agregar artículo</button>
                )}
                {!bloqueadoDragon && items.some((x) => x.articulo && !x.precio) && (
                  <button type="button" onClick={() => void traerPrecios()} title={`Completa los renglones con precio 0 con la lista ${f.dragon_lista} de Dragon`}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-surface2">$ Traer precios de {f.dragon_lista}</button>
                )}
                {trayendoPrecios && <span className="self-center text-xs text-amber-300">{trayendoPrecios}</span>}
                {!bloqueadoDragon && (
                  <label title="Una línea por artículo: 24+ZH000200%02XXL (cantidad + artículo % color y talle)"
                    className={`inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink hover:bg-surface2 ${importando ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
                    {importando ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />} Importar txt
                    <input type="file" accept=".txt,text/plain" className="hidden" disabled={importando}
                      onChange={(e) => { void importarTxt(e.target.files?.[0]); e.target.value = '' }} />
                  </label>
                )}
                {isAdmin && <button type="button" onClick={() => setVerJson((x) => !x)} className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-sub">Ver JSON</button>}
                <div className="ml-auto grid grid-cols-[auto_auto] gap-x-4 text-right text-xs text-sub">
                  <span>Unidades</span><b className="text-ink">{totUnidades.toLocaleString('es-AR')} ({totArticulos} art.)</b>
                  <span>Subtotal</span><b className="text-ink">{pesos(subtotal)}</b>
                  {descGeneral > 0 && <><span>Descuento {descGeneral.toLocaleString('es-AR')} %</span><b className="text-ink">−{pesos(montoDescGeneral)}</b></>}
                  <span>IVA 21 %</span><b className="text-ink">{pesos((subtotal - montoDescGeneral) * IVA)}</b>
                  <span className="text-sm">Total Dragon</span><b className="text-sm text-ink">{pesos(totalDragon)}</b>
                </div>
              </div>
              {importe && (
                <div className={`rounded-xl border p-2.5 text-xs ${importe.rechazadas.length ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-teal-500/30 bg-teal-500/10 text-teal-200'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p>{importe.agregadas} {importe.agregadas === 1 ? 'línea importada' : 'líneas importadas'}{importe.sinPrecio > 0 && `, ${importe.sinPrecio} sin precio en ${f.dragon_lista}: falta cargarlos`}.{importe.rechazadas.length > 0 && ` ${importe.rechazadas.length} sin importar:`}</p>
                    <button type="button" onClick={() => setImporte(null)} className="shrink-0 opacity-70 hover:opacity-100" aria-label="Cerrar aviso"><X size={13} /></button>
                  </div>
                  {importe.rechazadas.length > 0 && (
                    <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-auto">
                      {importe.rechazadas.map((r) => <li key={r.linea}>Línea {r.linea}: <b>{r.texto}</b> — {r.motivo}</li>)}
                    </ul>
                  )}
                </div>
              )}
              {verJson && (
                <pre className="max-h-60 overflow-auto rounded-xl border border-line bg-black/40 p-2.5 text-[11px] text-cyan-200">
                  {`// BaseDeDatos: ${f.dragon_base}\n` + JSON.stringify({
                    Letra: 'X', PuntoDeVenta: 164, Numero: oc?.numero ?? '(nuevo)', Proveedor: f.dragon_proveedor, ListaDePrecios: f.dragon_lista,
                    CondicionPagoPreferente: f.dragon_condicion, Motivo: f.dragon_motivo, Fecha: f.fecha_compra, FechaEntrega: f.fecha_entrega || f.fecha_compra,
                    Obs: f.observacion, ...(descGeneral > 0 ? { PorcentajeDescuento: descGeneral } : {}),
                    FacturaDetalle: items.filter((x) => x.articulo && x.cantidad > 0).map((x, n) => ({ NroItem: n + 1, Articulo: x.articulo, Color: x.color, Talle: x.talle, Cantidad: x.cantidad, Precio: x.precio, ...(x.descuento ? { Descuento: x.descuento } : {}) })),
                  }, null, 2)}
                </pre>
              )}
              <p className="text-xs text-sub">Se manda por la API de Dragon a través del puente (en menos de 1 minuto) con el mismo número de la OC. Queda registrado quién la mandó.</p>
            </div>
          )}
        </div>

        {error && <p className="mx-5 mb-2 rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-sm text-red-300">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5">
          <span className="max-w-md text-xs text-sub">{pie.ayuda}</span>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onCerrar} className="h-9 rounded-xl border border-line px-4 text-sm text-ink hover:bg-surface2">Cancelar</button>
            {pie.accion !== 'guardar' && (
              <button disabled={!!guardando} onClick={() => void guardar()} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm text-sub underline-offset-2 hover:text-ink hover:underline disabled:opacity-60">
                {guardando === 'guardar' && <Loader2 size={14} className="animate-spin" />} Solo guardar
              </button>
            )}
            <button disabled={!!guardando} onClick={() => void guardar(pie.accion === 'guardar' ? undefined : pie.accion)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-60 ${pie.accion === 'dragon' ? 'bg-teal-600 hover:bg-teal-700' : pie.accion === 'pedir' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-lime-600 hover:bg-lime-700'}`}>
              {guardando === pie.accion ? <Loader2 size={14} className="animate-spin" /> : pie.accion === 'pedir' ? '💬' : null} {pie.texto}
            </button>
          </div>
        </div>
      </div>
      {pedirAlta && <AltasProveedorOc nueva onCerrar={() => setPedirAlta(false)}
        inicial={{ razon_social: f.proveedor, cuit: f.proveedor_cuit, contacto: f.contacto, telefono: f.telefono, mail: f.mail }} />}
    </div>
  )
}
