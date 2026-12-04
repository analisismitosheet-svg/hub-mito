import { supabase } from '@/lib/supabase'

/* ------------------------------------------------------------------ */
/*  Menciones con @ (sql/menciones.sql).                                */
/*  El texto se guarda tal cual («@Nahuel Pérez revisá esto»); a quién  */
/*  se mencionó sale de buscar «@Nombre» de los usuarios en el texto.   */
/*  Al guardar, la pantalla llama a avisarMenciones(): queda la fila en */
/*  `menciones` (campana + bandeja /menciones) y sale el push.          */
/* ------------------------------------------------------------------ */

export interface UsuarioMencionable {
  id: string
  nombre: string
}

let cache: Promise<UsuarioMencionable[]> | null = null

/** Usuarios aprobados para la lista del @ (se piden una vez por sesión). */
export function usuariosMencionables(): Promise<UsuarioMencionable[]> {
  if (!supabase) return Promise.resolve([])
  if (!cache) {
    const sb = supabase
    cache = (async () => {
      const { data, error } = await sb.rpc('usuarios_mencionables')
      if (error) {
        cache = null
        return []
      }
      // Un usuario sin nombre ni email (los de legajo) viene con nombre null:
      // dejarlo pasar rompía el tablero entero al dibujar un texto con @
      return ((data as UsuarioMencionable[] | null) ?? [])
        .filter((u) => u && typeof u.nombre === 'string' && u.nombre.trim() !== '')
        .map((u) => ({ id: u.id, nombre: u.nombre.trim() }))
    })()
  }
  return cache
}

const esLetra = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c)

/** Ids de los usuarios mencionados en uno o más textos («@Nombre» completo, sin distinguir mayúsculas). */
export function mencionadosEn(textos: (string | null | undefined)[], usuarios: UsuarioMencionable[]): string[] {
  const ids = new Set<string>()
  // Los nombres más largos primero, así «@Ana María» no queda como «@Ana»
  const orden = [...usuarios].sort((a, b) => b.nombre.length - a.nombre.length)
  for (const t of textos) {
    if (!t || !t.includes('@')) continue
    let resto = t.toLowerCase()
    for (const u of orden) {
      const marca = `@${u.nombre.toLowerCase()}`
      let i = resto.indexOf(marca)
      while (i >= 0) {
        // ni pegado antes (un mail: ale@ana.com) ni seguido de más letras (@Anabel no es @Ana)
        if (!esLetra(resto[i - 1]) && !esLetra(resto[i + marca.length])) {
          ids.add(u.id)
          resto = resto.slice(0, i) + ' '.repeat(marca.length) + resto.slice(i + marca.length)
          break
        }
        i = resto.indexOf(marca, i + 1)
      }
    }
  }
  return [...ids]
}

/**
 * Deja las menciones y avisa por push a los que son nuevos en ese registro.
 * No tira error: la mención es un extra, lo que se guardó ya quedó.
 */
export async function avisarMenciones(a: {
  para: string[]
  modulo: string
  ref: string
  ruta: string
  titulo: string
  extracto?: string | null
}): Promise<void> {
  if (!supabase || !a.para.length) return
  try {
    const { data, error } = await supabase.rpc('mencionar', {
      p_para: a.para,
      p_modulo: a.modulo,
      p_ref: a.ref,
      p_ruta: a.ruta,
      p_titulo: a.titulo.slice(0, 200),
      p_extracto: a.extracto ? a.extracto.slice(0, 600) : null,
    })
    if (error || !data) return
    const { data: s } = await supabase.auth.getSession()
    const token = s.session?.access_token
    if (!token) return
    await fetch('/api/push?tipo=mencion', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
  } catch {
    /* sin aviso: la mención igual queda en la campana */
  }
}
