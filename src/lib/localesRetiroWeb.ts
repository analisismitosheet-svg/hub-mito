/**
 * Locales de retiro de la tienda web (Tiendanube) cruzados con su base de transporte.
 *
 * La opción de envío de Tiendanube trae el nombre del local escrito de varias formas
 * ("Loca Indonesia - 9 de Julio 130 (Centro)", "Local Indonesia - Paseo libertad lugones"…)
 * y la dirección del retiro (shipping_pickup_details). Cada uno se cruzó por esa dirección
 * con tracking_bases (las bases de la app de Transporte) el 02/12/2026:
 *   9 de Julio 130 -> 9DEJU2 · Duarte Quirós 1400 -> NCEND2 · Fray Luis Beltrán 5008 -> LIBED
 *   Elías Yofre 1050 -> ESPID · Bodereau 7571 -> RIVED · Sabattini 3250 -> R9D · 9 de Julio 20 VCP -> VCPD
 * Un local nuevo de retiro hay que sumarlo acá (y que exista la base en Transporte).
 */

export interface LocalRetiro {
  re: RegExp
  nombre: string
  /** base de la app de Transporte (destino del QR) */
  base: string
  direccion: string
}

export const LOCALES_RETIRO: LocalRetiro[] = [
  { re: /9 de julio/i, nombre: '9 de Julio', base: '9DEJU2', direccion: '9 de Julio 130, Centro, Córdoba' },
  { re: /nuevo centro/i, nombre: 'Nuevo Centro', base: 'NCEND2', direccion: 'Duarte Quirós 1400 (Nuevo Centro Shopping), Córdoba' },
  { re: /lugones/i, nombre: 'Libertad Lugones', base: 'LIBED', direccion: 'Fray Luis Beltrán 5008 (Paseo Libertad), Córdoba' },
  { re: /rivera/i, nombre: 'Libertad Rivera', base: 'RIVED', direccion: 'Av. Enrique Bodereau 7571 (Paseo Libertad), Córdoba' },
  { re: /ruta 9/i, nombre: 'Libertad Ruta 9', base: 'R9D', direccion: 'Av. Amadeo Sabattini 3250 (Libertad), Córdoba' },
  { re: /jockey/i, nombre: 'Paseo del Jockey', base: 'ESPID', direccion: 'Elías Yofre 1050 (Paseo del Jockey), Córdoba' },
  { re: /carlos paz/i, nombre: 'Villa Carlos Paz', base: 'VCPD', direccion: '9 de Julio 20, Villa Carlos Paz' },
]

/** Los pedidos web salen del stock de 9 de Julio (base DRAGONFISH_9DEJUL2) */
export const ORIGEN_WEB = '9DEJU2'

export const localRetiro = (opcionEnvio: string | null | undefined) =>
  LOCALES_RETIRO.find((l) => l.re.test(opcionEnvio ?? '')) ?? null

/**
 * Envíos por MiPack (07/12/2026): también llevan membrete con QR, pero no viajan por Transporte
 * (destino = 9 de Julio, como los que retiran ahí). 9 de Julio lo escanea al entregárselo a MiPack
 * y el circuito de estados (puente-sql/scripts/tn-estados.js) lo pasa a «Enviado» en Tiendanube.
 */
export const MIPACK_WEB: LocalRetiro = {
  re: /mi ?pack/i, nombre: 'Envío MiPack', base: ORIGEN_WEB,
  direccion: 'Lo retira MiPack en 9 de Julio 130 · escanear al entregarlo',
}
export const esMiPack = (l: LocalRetiro | null | undefined) => l === MIPACK_WEB

/**
 * Envíos a domicilio por E-Pick (10/12/2026, por el #45355): llevan membrete con QR como MiPack
 * (destino = 9 de Julio, no viajan por Transporte). Solo el membrete: los estados en Tiendanube
 * los mueve la app de E-Pick, tn-estados.js no los toca.
 */
export const EPICK_WEB: LocalRetiro = {
  re: /e-?pick/i, nombre: 'Envío E-Pick', base: ORIGEN_WEB,
  direccion: 'Lo retira E-Pick en 9 de Julio 130',
}
export const esEpick = (l: LocalRetiro | null | undefined) => l === EPICK_WEB

/**
 * Código del QR para la app de Transporte: ORIGEN-NRO-DESTINO-SI (SI = pedido web).
 * NRO = WEB + número del pedido. Siempre un bulto por pedido (pedido del usuario, 02/12/2026).
 * Ej.: 9DEJU2-WEB45221-NCEND2-SI
 */
export function codigoMembrete(pedido: number, destino: string) {
  return `${ORIGEN_WEB}-WEB${pedido}-${destino}-SI`
}
