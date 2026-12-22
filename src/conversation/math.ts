import { GFM, parser } from '@lezer/markdown'
import type { Tree } from '@lezer/common'

const markdown = parser.configure(GFM)
export type Segment = { start: number; end: number; formula?: string; display?: boolean }
export const hasMath = (text: string) => /\$|\\(?:[([]|begin\{)|(?:\x60{3,}|~{3,})\s*math\b/i.test(text)

const maxLength = 16384
// KaTeX checks the grammar. Reject definitions, external resources and HTML
// even when KaTeX would silently replace an untrusted command with red text.
function safe(expression: string) {
  if (!expression.trim() || expression.length > maxLength || expression.includes('\x60')) return false
  let depth = 0
  for (const [token] of expression.matchAll(/\\(?:[A-Za-z]+|.)|[{}]/g)) {
    if (
      /^\\(?:[egx]?def|let|futurelet|global|[a-z]*command|[a-z]*environment|html\w*|href|url|includegraphics|input|include|require|catcode|csname|write|read)$/i.test(
        token,
      )
    )
      return false
    if (token === '{' && ++depth > 64) return false
    if (token === '}' && --depth < 0) return false
  }
  return !depth
}

function expressionAt(text: string, start: number, limit: number) {
  const environment = text.startsWith('\\begin{', start)
    ? /^\\begin\{((?:equation|align|alignat|gather|multline|flalign)\*?|aligned|alignedat|gathered|split|cases|[pbBvV]?matrix|array)\}/.exec(
        text.slice(start, start + 40),
      )
    : null
  const open =
    environment?.[0] ?? (text[start] === '$' && text[start + 1] !== '$' ? '$' : text.slice(start, start + 2))
  if (!environment && !['$', '$$', '\\(', '\\['].includes(open)) return
  const close = environment
    ? '\\end{' + environment[1] + '}'
    : open === '\\['
      ? '\\]'
      : open === '\\('
        ? '\\)'
        : open
  const display = open !== '$' && open !== '\\('
  const from = start + open.length
  if (open === '$' && /[\p{L}\d]/u.test(text[start - 1] ?? '')) return
  for (let to = from; to < limit && to - from <= maxLength;) {
    if (text.startsWith(close, to)) {
      const end = to + close.length
      if (open === '$' && (/\s/.test(text[from]) !== /\s/.test(text[to - 1]) || /\d/.test(text[end] ?? ''))) return
      const value = environment ? text.slice(start, end) : text.slice(from, to)
      return { start, end, display, formula: safe(value) ? value : undefined }
    }
    if (open === '$' && text[to] === '\n') break
    if (text.startsWith(open, to) && open !== close) break
    to += text[to] === '\\' ? 2 : 1
  }
}

// Work in the original UTF-16 coordinates throughout, including delimiters.
// The Markdown parser owns code boundaries, including nested and open fences.
export function mathSegments(text: string, tree?: Tree): Segment[] {
  const parts: Segment[] = []
  let plain = 0
  function add(part: Segment) {
    if (plain < part.start) parts.push({ start: plain, end: part.start })
    parts.push(part)
    plain = part.end
  }
  // Avoid allocating tens of thousands of formula subtrees for degenerate
  // input. A long document with ordinary math still renders normally.
  if (hasMath(text) && (text.match(/\$|\\[([]/g)?.length ?? 0) <= 4096) {
    let pos = 0
    function scan(to: number) {
      while (pos < to && parts.length < 1024) {
        const c = text[pos]
        const part = (c === '$' || c === '\\') && expressionAt(text, pos, to)
        if (part) {
          add(part)
          pos = part.end
        } else pos += c === '\\' || text.startsWith('$$', pos) ? 2 : 1
      }
    }
    const document = tree ?? markdown.parse(text)
    document.iterate({
      enter(node) {
        if (!['InlineCode', 'FencedCode', 'CodeBlock', 'URL', 'HTMLBlock'].includes(node.name)) return
        scan(node.from)
        if (node.name === 'FencedCode' && parts.length < 1024) {
          const info = node.node.getChild('CodeInfo')
          const code = node.node.getChild('CodeText')
          if (info && code && text.slice(info.from, info.to).trim().toLowerCase() === 'math') {
            const formula = text.slice(code.from, code.to)
            if (safe(formula)) add({ start: node.from, end: node.to, formula, display: true })
          }
        }
        pos = node.to
        return false
      },
    })
    scan(text.length)
  }
  if (plain < text.length) parts.push({ start: plain, end: text.length })
  return parts
}

// Hide TeX from Markdown until block parsing is done. In particular, a minus
// sign on its own line isn't a list and a norm bar isn't a table separator.
export function parseProse(text: string) {
  const tree = markdown.parse(text)
  const parts = mathSegments(text, tree)
  const formulas = new Map(parts.filter((p) => p.display !== undefined).map((p) => [p.start, p]))
  if (!formulas.size) return { tree, formulas }
  const masked = parts
    .map((p) => (p.display === undefined ? text.slice(p.start, p.end) : 'x'.repeat(p.end - p.start)))
    .join('')
  const parser = markdown.configure({
    defineNodes: ['Formula'],
    parseInline: [
      {
        name: 'Formula',
        parse(cx, _next, pos) {
          const part = formulas.get(pos)
          return part ? cx.addElement(cx.elt('Formula', pos, part.end)) : -1
        },
      },
    ],
  })
  return { tree: parser.parse(masked), formulas }
}
