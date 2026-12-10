/**
 * Órdenes de compras · Solicitud de alta de proveedor en Flexxus.
 * Base: sql/ordenes_compra_altas_proveedor.sql (tabla ordenes_compra_altas_proveedor, RPC oc_alta_proveedor_*,
 * bucket privado oc-altas-proveedor con la constancia de CUIT en PDF). Pantalla: botón «Alta de proveedor»
 * en src/pages/OrdenesCompra.tsx y el enlace del buscador de Razón social de la OC.
 */
import { supabase } from '@/lib/supabase'
import { apiInforme } from '@/lib/ordenesCompra'

function sb() {
  if (!supabase) throw new Error('Supabase no está configurado')
  return supabase
}

export type EstadoAlta = 'pendiente' | 'alta' | 'rechazada'
export interface AltaProveedor {
  id: number
  razon_social: string
  cuit: string
  contacto: string | null
  telefono: string
  mail: string
  alias: string
  banco: string | null
  cbu: string | null
  titular: string | null
  forma_pago: string
  plazo_pago: string
  constancia_path: string
  observacion: string | null
  estado: EstadoAlta
  flexxus_codigo: string | null
  motivo: string | null
  pedida_por: string | null
  pedida_por_nombre: string | null
  pedida_at: string
  resuelta_por_nombre: string | null
  resuelta_at: string | null
}
export interface NuevaAlta {
  razon_social: string; cuit: string; contacto: string; telefono: string; mail: string
  alias: string; banco: string; cbu: string; titular: string; forma_pago: string; plazo_pago: string; observacion: string
}

export const soloDigitos = (v: string) => v.replace(/\D/g, '')
export const cuitLindo = (v: string) => { const d = soloDigitos(v); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : v }

/** Dígito verificador del CUIT/CUIL (módulo 11 de ARCA). */
export function cuitValido(v: string): boolean {
  const d = soloDigitos(v)
  if (d.length !== 11) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const s = pesos.reduce((a, p, i) => a + p * Number(d[i]), 0)
  const r = 11 - (s % 11)
  const dv = r === 11 ? 0 : r === 10 ? 9 : r
  return dv === Number(d[10])
}

export async function cargarAltas(): Promise<AltaProveedor[]> {
  const { data, error } = await sb().from('ordenes_compra_altas_proveedor').select('*').order('pedida_at', { ascending: false }).limit(500)
  if (error) throw new Error(error.message)
  return (data ?? []) as AltaProveedor[]
}

/** CUIT (sin guiones) → código y razón social en el maestro de Flexxus, para avisar que ya está. */
export async function altasEnFlexxus(cuits: string[]): Promise<Record<string, { codigo: string; razon_social: string }>> {
  if (!cuits.length) return {}
  const { data, error } = await sb().rpc('oc_altas_en_flexxus', { p_cuits: [...new Set(cuits)] })
  if (error) return {}
  return Object.fromEntries(((data ?? []) as Array<{ cuit: string; codigo: string; razon_social: string }>).map((r) => [r.cuit, { codigo: r.codigo, razon_social: r.razon_social }]))
}

/** Sube la constancia (carpeta = uid del usuario, la exige el bucket) y crea la solicitud. */
export async function pedirAlta(datos: NuevaAlta, constancia: File): Promise<number> {
  const { data: u } = await sb().auth.getUser()
  const uid = u.user?.id
  if (!uid) throw new Error('Sesión vencida: volvé a entrar')
  const limpio = constancia.name.replace(/[^\w.-]+/g, '_').slice(-80)
  const path = `${uid}/${Date.now()}_${limpio}`
  const { error: eArch } = await sb().storage.from('oc-altas-proveedor').upload(path, constancia, { upsert: false, contentType: 'application/pdf' })
  if (eArch) throw new Error(`No se pudo subir la constancia: ${eArch.message}`)
  const { data, error } = await sb().rpc('oc_alta_proveedor_pedir', { p: { ...datos, constancia_path: path } })
  if (error) throw new Error(error.message)
  return data as number
}

export async function resolverAlta(id: number, estado: EstadoAlta, codigo?: string, motivo?: string): Promise<void> {
  const { error } = await sb().rpc('oc_alta_proveedor_resolver', { p_id: id, p_estado: estado, p_codigo: codigo ?? null, p_motivo: motivo ?? null })
  if (error) throw new Error(error.message)
}

export async function urlConstancia(path: string): Promise<string | null> {
  const { data } = await sb().storage.from('oc-altas-proveedor').createSignedUrl(path, 600)
  return data?.signedUrl ?? null
}

/** Aviso por Telegram a los elegidos en Autorizadores (api/informe {ocAlta}). Nunca hace fallar el pedido. */
export async function avisarAlta(id: number): Promise<string> {
  try {
    const r = await apiInforme<{ enviados: string[]; errores: string[] }>({ ocAlta: id })
    if (r.enviados.length) return `Le avisamos por Telegram a ${r.enviados.join(', ')}.`
    return `No salió el aviso por Telegram${r.errores.length ? `: ${r.errores.join('; ')}` : ''}.`
  } catch (e) {
    return `No salió el aviso por Telegram: ${(e as Error).message}.`
  }
}
