/**
 * Salud del sistema: estado de cada proceso (lo usan la pantalla y /api/informe?evento=salud).
 * Tabla salud_procesos, ver sql/salud_y_auditoria.sql.
 */

export interface ProcesoSalud {
  proceso: string
  nombre: string
  tipo: 'latido' | 'externo'
  descripcion: string | null
  max_sin_ok_min: number
  errores_para_aviso: number
  activo: boolean
  orden: number
  ultimo_fin: string | null
  ultimo_ok_at: string | null
  ok: boolean | null
  detalle: string | null
  duracion_ms: number | null
  errores_seguidos: number
  estado_avisado: string | null
  avisado_at: string | null
}

/**
 * ok: anda · error_suelto: falló la última pero todavía no llega al umbral · falla: falla seguido
 * atrasado: no corre bien hace más de lo esperado · sin_datos: todavía no informó · apagado: no se vigila
 */
export type EstadoSalud = 'ok' | 'error_suelto' | 'falla' | 'atrasado' | 'sin_datos' | 'apagado'

export function estadoDe(p: ProcesoSalud, ahora = Date.now()): EstadoSalud {
  if (!p.activo) return 'apagado'
  if (!p.ultimo_fin) return 'sin_datos'
  if (p.ok === false && p.errores_seguidos >= Math.max(1, p.errores_para_aviso)) return 'falla'
  const ultimoOk = p.ultimo_ok_at ? Date.parse(p.ultimo_ok_at) : 0
  // Nunca anduvo: se espera al umbral de errores (arriba) en vez de avisar al primero
  if (!ultimoOk) return p.ok === false ? 'error_suelto' : 'sin_datos'
  if (ahora - ultimoOk > p.max_sin_ok_min * 60_000) return 'atrasado'
  if (p.ok === false) return 'error_suelto'
  return 'ok'
}

/** Estados que disparan el aviso por Telegram. */
export const esCaida = (e: EstadoSalud): boolean => e === 'falla' || e === 'atrasado'

/** «hace 3 min», «hace 2 h 10 min», «hace 3 días». */
export function haceCuanto(iso: string | null, ahora = Date.now()): string {
  if (!iso) return 'nunca'
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000))
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 48) return `hace ${h} h${min % 60 ? ` ${min % 60} min` : ''}`
  return `hace ${Math.floor(h / 24)} días`
}

/** «cada 15 min», «cada 3 h», «1 día» para mostrar la tolerancia. */
export function minutosATexto(min: number): string {
  if (min < 60) return `${min} min`
  if (min < 48 * 60) return `${Math.round((min / 60) * 10) / 10} h`
  return `${Math.round(min / 1440)} días`
}
