import { Fragment, type ReactNode } from 'react'

/**
 * Muestra un Markdown simple (los de docs/mapa) como elementos de React, sin HTML crudo
 * (nada de dangerouslySetInnerHTML: respeta la CSP). Soporta: títulos, párrafos, listas,
 * tablas, bloques de código, citas, separadores, **negrita**, _cursiva_, `código`,
 * [links](url), [links](#ancla) y [[notas]] de Obsidian (se muestran en negrita).
 */

export function slugTitulo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

function irAncla(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
  const destino = document.getElementById(id)
  if (!destino) return
  e.preventDefault()
  destino.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

const RE_INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\)|(?<![\w])_[^_]+_(?![\w]))/g

function inline(texto: string): ReactNode[] {
  const partes = texto.split(RE_INLINE)
  return partes.map((p, i) => {
    if (!p) return null
    if (p.startsWith('`') && p.endsWith('`'))
      return (
        <code key={i} className="rounded bg-surface2 px-1 py-0.5 font-mono text-[0.85em] text-ink">
          {p.slice(1, -1)}
        </code>
      )
    if (p.startsWith('**')) return <strong key={i} className="font-semibold text-ink">{inline(p.slice(2, -2))}</strong>
    if (p.startsWith('[[')) return <strong key={i} className="font-semibold text-ink">{p.slice(2, -2)}</strong>
    if (p.startsWith('_') && p.endsWith('_')) return <em key={i}>{p.slice(1, -1)}</em>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p)
    if (link) {
      const [, txt, url] = link
      if (url.startsWith('#'))
        return (
          <a key={i} href={url} onClick={(e) => irAncla(e, url.slice(1))} className="font-medium text-sky-500 hover:underline">
            {inline(txt)}
          </a>
        )
      if (/^https?:\/\//.test(url))
        return (
          <a key={i} href={url} target="_blank" rel="noreferrer" className="font-medium text-sky-500 hover:underline">
            {inline(txt)}
          </a>
        )
      return <Fragment key={i}>{inline(txt)}</Fragment>
    }
    return <Fragment key={i}>{p}</Fragment>
  })
}

function celdas(linea: string): string[] {
  return linea.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
}

export default function VisorMarkdown({ texto }: { texto: string }) {
  const lineas = texto.replace(/\r\n/g, '\n').split('\n')
  const bloques: ReactNode[] = []
  let i = 0
  let k = 0

  while (i < lineas.length) {
    const l = lineas[i]
    const t = l.trim()

    if (!t) {
      i++
      continue
    }

    // Bloque de código
    if (t.startsWith('```')) {
      const codigo: string[] = []
      i++
      while (i < lineas.length && !lineas[i].trim().startsWith('```')) codigo.push(lineas[i++])
      i++
      bloques.push(
        <pre key={k++} className="my-2 overflow-x-auto rounded-lg border border-line bg-surface2 p-3 font-mono text-xs text-ink">
          {codigo.join('\n')}
        </pre>,
      )
      continue
    }

    // Títulos
    const h = /^(#{1,4})\s+(.*)$/.exec(t)
    if (h) {
      const nivel = h[1].length
      const id = slugTitulo(h[2])
      const clase =
        nivel === 1
          ? 'mt-2 mb-3 font-display text-xl font-semibold text-ink'
          : nivel === 2
            ? 'mt-6 mb-2 font-display text-lg font-semibold text-ink'
            : 'mt-5 mb-2 text-base font-semibold text-ink'
      const Tag = (nivel === 1 ? 'h2' : nivel === 2 ? 'h3' : 'h4') as 'h2'
      bloques.push(
        <Tag key={k++} id={id} className={`scroll-mt-20 ${clase}`}>
          {inline(h[2])}
        </Tag>,
      )
      i++
      continue
    }

    // Separador
    if (/^-{3,}$/.test(t)) {
      bloques.push(<hr key={k++} className="my-5 border-line" />)
      i++
      continue
    }

    // Tabla
    if (t.startsWith('|') && i + 1 < lineas.length && /^\|?\s*:?-{2,}/.test(lineas[i + 1].trim())) {
      const cab = celdas(t)
      i += 2
      const filas: string[][] = []
      while (i < lineas.length && lineas[i].trim().startsWith('|')) filas.push(celdas(lineas[i++]))
      bloques.push(
        <div key={k++} className="my-3 overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface2 text-xs uppercase tracking-wide text-sub">
              <tr>
                {cab.map((c, j) => (
                  <th key={j} className="px-3 py-2 font-medium">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f, fi) => (
                <tr key={fi} className="border-t border-line align-top">
                  {f.map((c, j) => (
                    <td key={j} className="px-3 py-2 text-sub">
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    // Cita
    if (t.startsWith('>')) {
      const txt: string[] = []
      while (i < lineas.length && lineas[i].trim().startsWith('>')) txt.push(lineas[i++].trim().replace(/^>\s?/, ''))
      bloques.push(
        <blockquote key={k++} className="my-3 rounded-r-lg border-l-4 border-amber-500/60 bg-amber-500/5 px-3 py-2 text-sm text-ink">
          {inline(txt.join(' '))}
        </blockquote>,
      )
      continue
    }

    // Listas (con sub-renglones indentados, incluidos bloques de código)
    const esItem = (s: string) => /^(\s*)(-|\d+\.)\s+/.exec(s)
    if (esItem(l)) {
      const ordenada = /^\s*\d+\./.test(l)
      const sangria = (s: string) => /^\s*/.exec(s)![0].length
      const base = sangria(l)
      const items: ReactNode[] = []
      while (i < lineas.length && esItem(lineas[i]) && sangria(lineas[i]) === base) {
        const texto = lineas[i].replace(/^\s*(-|\d+\.)\s+/, '')
        i++
        // Contenido con más sangría debajo del ítem (sub-lista o bloque de código)
        const sub: string[] = []
        const masAdentro = (s?: string) => s !== undefined && s.trim() !== '' && sangria(s) > base
        while (i < lineas.length && (masAdentro(lineas[i]) || (lineas[i].trim() === '' && masAdentro(lineas[i + 1])))) {
          sub.push(lineas[i].slice(Math.min(sangria(lineas[i]), base + 3)))
          i++
        }
        items.push(
          <li key={items.length} className="pl-1">
            {inline(texto)}
            {sub.length > 0 && <VisorMarkdown texto={sub.join('\n')} />}
          </li>,
        )
      }
      const clase = `my-2 space-y-1 pl-5 text-sm text-sub ${ordenada ? 'list-decimal' : 'list-disc'}`
      bloques.push(ordenada ? <ol key={k++} className={clase}>{items}</ol> : <ul key={k++} className={clase}>{items}</ul>)
      continue
    }

    // Párrafo
    const parr: string[] = []
    while (
      i < lineas.length &&
      lineas[i].trim() &&
      !/^(#{1,4}\s|```|>|\||-{3,}$)/.test(lineas[i].trim()) &&
      !esItem(lineas[i])
    )
      parr.push(lineas[i++].trim())
    bloques.push(
      <p key={k++} className="my-2 text-sm leading-relaxed text-sub">
        {inline(parr.join(' '))}
      </p>,
    )
  }

  return <>{bloques}</>
}
