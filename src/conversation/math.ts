export type Segment = { start: number; end: number; formula?: string; display?: boolean }

// Only a small expression grammar is sent to KaTeX. Macros, environments,
// styling, file commands, references and embedded HTML all stay literal.
const supported = new Set(
  (
    'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ' +
    'sqrt frac dfrac tfrac binom sum prod int iint oint partial nabla infty pm mp times div cdot circ otimes oplus cap cup dots ldots cdots vdots ddots ' +
    'sin cos tan cot arcsin arccos arctan sinh cosh tanh exp log ln min max lim sup inf arg gcd det dim mod pmod bmod ' +
    'left right lvert rvert lVert rVert langle rangle vert Vert approx sim equiv ne neq le leq ge geq ll gg propto subset subseteq supset supseteq in notin forall exists emptyset to mapsto rightarrow leftarrow implies iff Rightarrow Leftrightarrow ' +
    'quad qquad text mathbf mathrm mathit mathcal mathbb boldsymbol hat widehat tilde bar vec dot ddot overline underline'
  ).split(' '),
)

function safe(expression: string) {
  if (expression.length > 1024 || !expression.trim() || /[%#&\x60$<>]/.test(expression)) return false
  let depth = 0
  for (const token of expression.matchAll(/\\([A-Za-z]+|.)|[{}]/g)) {
    if (token[1]) {
      if (!supported.has(token[1]) && !/^[,!:; |{}%_]$/.test(token[1])) return false
    } else if (token[0] === '{') {
      if (++depth > 32) return false
    } else if (--depth < 0) return false
  }
  return !depth
}

export function mathSegments(text: string): Segment[] {
  const parts: Segment[] = []
  let plain = 0
  let formulas = 0
  if (text.length <= 100000) {
    for (let i = 0; i < text.length && formulas < 64;) {
      const ch = text[i]
      // Honor runs of backticks and fenced blocks, including incomplete code.
      if (ch === '\x60' || (text.startsWith('~~~', i) && (i === 0 || text[i - 1] === '\n'))) {
        let after = i + 1
        while (text[after] === ch) after++
        const end = text.indexOf(text.slice(i, after), after)
        if (end === -1) break
        i = end + after - i
        continue
      }
      const open =
        ch === '$'
          ? text[i + 1] === '$'
            ? '$$'
            : '$'
          : text.startsWith('\\(', i)
            ? '\\('
            : text.startsWith('\\[', i)
              ? '\\['
              : ''
      if (!open) {
        i += ch === '\\' ? 2 : 1
        continue
      }
      const from = i + open.length
      if (open === '$' && (/[\s\d]/.test(text[from] ?? '') || /[\p{L}\d]/u.test(text[i - 1] ?? ''))) {
        i = from
        continue
      }
      const display = open === '$$' || open === '\\['
      const close = open === '\\[' ? '\\]' : open === '\\(' ? '\\)' : open
      let to = from
      while (to < text.length && to - from <= 1024 && !text.startsWith(close, to)) {
        if (!display && text[to] === '\n') break
        to += text[to] === '\\' ? 2 : 1
      }
      if (!text.startsWith(close, to)) {
        i = from
        continue
      }
      const end = to + close.length
      const formula = text.slice(from, to)
      if (safe(formula) && !(open === '$' && (/\s/.test(text[to - 1]) || /[\d$]/.test(text[end] ?? '')))) {
        if (plain < i) parts.push({ start: plain, end: i })
        parts.push({ start: i, end, formula, display })
        formulas++
        plain = end
      }
      i = end
    }
  }
  if (plain < text.length) parts.push({ start: plain, end: text.length })
  return parts
}

// Endpoints in a rendered glyph have no trustworthy source offset. Endpoints
// on either side of a whole expression do include its exact source delimiters.
export function mathRange(container: HTMLElement, source: string) {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return
  function offset(node: Node, at: number) {
    if (node === container)
      return at === container.children.length
        ? source.length
        : Number(container.children[at]?.getAttribute('data-start'))
    const span = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)
    if (!span || span.parentElement !== container || span.hasAttribute('data-formula')) return
    const start = Number(span.getAttribute('data-start')),
      end = Number(span.getAttribute('data-end'))
    if (source.slice(start, end) !== span.textContent) return
    if (node === span) return at ? end : start
    if (span.childNodes.length === 1) return start + at
  }
  const start = offset(range.startContainer, range.startOffset)
  const end = offset(range.endContainer, range.endOffset)
  if (start != null && end != null && end > start) return { start, end }
}
