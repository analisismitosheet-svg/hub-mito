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
 * Código del QR para la app de Transporte: ORIGEN-NRO-DESTINO-SI (SI = pedido web).
 * NRO = WEB + número del pedido, con (bulto/total) si va en más de un bulto
 * (Transporte toma el sufijo como parte del ID: cada bulto es uno distinto).
 * Ej.: 9DEJU2-WEB45221-NCEND2-SI · 9DEJU2-WEB45221(2/3)-NCEND2-SI
 */
export function codigoMembrete(pedido: number, destino: string, bulto = 1, total = 1) {
  return `${ORIGEN_WEB}-WEB${pedido}${total > 1 ? `(${bulto}/${total})` : ''}-${destino}-SI`
}
