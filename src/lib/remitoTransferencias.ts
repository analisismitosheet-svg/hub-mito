import { supabase } from './supabase'

/* ------------------------------------------------------------------ */
/*  Remitir mercadería desde transferencias (sql/remitos_desde_        */
/*  transferencias.sql): renglones pendientes que salen del local,     */
/*  picking guardado por renglón y cierre (hecho / faltante).          */
/* ------------------------------------------------------------------ */

export interface ItemPendiente {
  id: string
  lote_id: string
  lote: string
  lote_obs: string
  lote_creado: string
  lote_por: string
  destino: string
  articulo: string
  descripcion: string
  color: string
  talle: string
  cantidad: number
  pickeadas: number
  pick_por: string | null
  pick_at: string | null
}

function db() {
  if (!supabase) throw new Error('Supabase no está configurado.')
  return supabase
}

export async function pendientesRemito(origen: string): Promise<ItemPendiente[]> {
  const { data, error } = await db().rpc('remito_transferencias_pendientes', { p_origen: origen })
  if (error) throw new Error(error.message)
  return (data ?? []) as ItemPendiente[]
}

/** +1 / −1 unidad pickeada; devuelve lo pickeado del renglón. */
export async function moverPicking(origen: string, item: string, delta: 1 | -1): Promise<number> {
  const { data, error } = await db().rpc('remito_picking_mover', { p_origen: origen, p_item: item, p_delta: delta })
  if (error) throw new Error(error.message)
  return Number(data) || 0
}

export async function cerrarTransferencias(
  origen: string, remito: string, destino: string, obs: string,
  items: { id: string; enviado: number; motivo?: string }[],
): Promise<{ hechos: number; faltantes: number; partidos: number; salteados: number }> {
  const { data, error } = await db().rpc('remito_transferencias_cerrar', {
    p_origen: origen, p_remito: remito, p_destino: destino, p_obs: obs, p_items: items,
  })
  if (error) throw new Error(error.message)
  return data as { hechos: number; faltantes: number; partidos: number; salteados: number }
}

/**
 * Destino de la transferencia → cliente de Dragon del remito (el «CLIENTE REPO»,
 * mismo mapeo que puente-sql/reparto-dragon.js y repo-diaria.js).
 */
const CLIENTE_DRAGON: Record<string, string> = {
  VCPD: 'VCPD', WALMARTD: 'WALTD', WALMART: 'WALTD', DINOD: 'DINOD', RIVERAD: 'RIVED', CFRA: 'CFRA',
  RUTA9D: 'R9D', RUTA9D2: 'R9D', CFR9: 'CFR9', BUSTOD: 'BUSTD', BUSTOS: 'BUSTD', CFD: 'CFD', CFPO: 'CFPO',
  GRALPAZ: 'GPAZD', GPAZD: 'GPAZD', MUNOZ: 'MUNOD', '9DEJULIO': '9DEJU2', LIBERD: 'LIBED', ESPINOD: 'ESPID',
  NVOCED: 'NCEND2', CFR4: 'CFR4', POLO52: 'POLO52', POLO52D: 'POLO52', MAYORD: 'MITO',
}
export function clienteDragon(destino: string): string {
  const d = destino.trim().toUpperCase()
  if (CLIENTE_DRAGON[d]) return CLIENTE_DRAGON[d]
  if (d.startsWith('MITO')) return 'MITO'
  return d
}

/** Observaciones genéricas de los lotes: en el remito va el nombre del lote en su lugar. */
const GENERICAS = /^(cascada entre locales \(autom[aá]tica\)|reparto manual)$/i
export const obsDeLote = (nombre: string, obs: string) => (obs.trim() && !GENERICAS.test(obs.trim()) ? obs.trim() : nombre.trim())
export const esUrgente = (obs: string) => /URGENTE|CLIENTE/i.test(obs)
