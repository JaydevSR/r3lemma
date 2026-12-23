import { createElement, memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SyntaxNode } from '@lezer/common'
import { render } from 'katex'
import { parseProse, type Segment } from './conversation/math'
import { sourceRange, sources } from './sourceRange'
import { sourceUrl } from './references'
import './rich-text.css'

type Props = {
  children: string
  onFormula?: (start: number, end: number) => void
  links?: boolean
  compact?: boolean
  plain?: ReactNode
  after?: ReactNode
}

function Formula({ part, text, choose }: { part: Segment; text: string; choose?: Props['onFormula'] }) {
  const node = useRef<HTMLSpanElement>(null)
  const [failed, fail] = useState(false)
  useLayoutEffect(() => {
    if (!part.formula) return
    try {
      const wrapper = document.createElement('span')
      render(part.formula, wrapper, {
        output: 'mathml',
        displayMode: part.display,
        strict: 'ignore',
        throwOnError: true,
        trust: false,
        maxExpand: 500,
        maxSize: 12,
      })
      const math = wrapper.querySelector('math')
      if (
        !math ||
        [math, ...math.querySelectorAll('*')].some(
          (n) =>
            n.namespaceURI !== 'http://www.w3.org/1998/Math/MathML' ||
            [...n.attributes].some((a) => /^on|href|src/i.test(a.name)),
        )
      )
        throw Error()
      node.current?.replaceChildren(math)
    } catch {
      fail(true)
    }
  }, [part])
  const bounds = { 'data-start': part.start, 'data-end': part.end }
  if (failed || !part.formula) return <span {...bounds}>{text}</span>
  const props = {
    ...bounds,
    className: 'math-formula',
    'data-formula': part.display ? 'display' : 'inline',
    title: text,
  }
  return choose ? (
    <button
      type="button"
      {...props}
      aria-label={'Show source for ' + text}
      onClick={() => choose(part.start, part.end)}
    >
      <span ref={node} />
    </button>
  ) : (
    <span {...props} ref={node} />
  )
}

function nodes(node: SyntaxNode) {
  const list: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) list.push(child)
  return list
}

// Render only known Markdown constructs. Neither raw HTML nor image URLs
// are injected into the document. Each visible leaf retains its source span.
export const RichText = memo(function RichText({
  children: text,
  onFormula,
  compact,
  links = !compact,
  plain,
  after,
}: Props) {
  const { tree, formulas } = useMemo(() => parseProse(text), [text])
  const blocks = nodes(tree.topNode)
  if (blocks.every((block) => block.name === 'Paragraph' && !block.firstChild)) return plain ?? text

  function literal(start: number, end: number, value = text.slice(start, end)) {
    if (end <= start) return null
    return (
      <span key={start} data-start={start} data-end={end}>
        {value}
      </span>
    )
  }
  function inline(node: SyntaxNode, from = node.from, to = node.to) {
    const content: ReactNode[] = []
    for (const child of nodes(node)) {
      if (child.from < from || child.to > to) continue
      content.push(literal(from, child.from), element(child))
      from = child.to
    }
    content.push(literal(from, to))
    return content
  }
  function row(node: SyntaxNode, alignment: string[]) {
    const Cell = node.name === 'TableHeader' ? 'th' : 'td'
    const cells: (SyntaxNode | null)[] = []
    let cell: SyntaxNode | null = null
    for (const child of nodes(node)) {
      if (child.name === 'TableCell') cell = child
      else if (child.name === 'TableDelimiter' && child.from !== node.from) {
        cells.push(cell)
        cell = null
      }
    }
    if (cell) cells.push(cell)
    return (
      <tr key={node.from}>
        {alignment.map((align, i) => (
          <Cell
            key={i}
            style={{ textAlign: align.endsWith(':') ? (align.startsWith(':') ? 'center' : 'right') : 'left' }}
          >
            {cells[i] && inline(cells[i])}
          </Cell>
        ))}
      </tr>
    )
  }
  function element(node: SyntaxNode): ReactNode {
    const { name, from, to } = node
    const raw = text.slice(from, to)
    const childBlocks = () => nodes(node).map(element)
    if (/^(ATX|Setext)Heading/.test(name)) {
      // Plain headings have just one child: the opening hashes for ATX,
      // or the underline for Setext. Don't use that mark for both bounds.
      const opening = name.startsWith('ATX') ? node.firstChild : null
      const start = opening?.name === 'HeaderMark' ? opening.to : from
      const closing = node.lastChild
      const end = closing?.name === 'HeaderMark' && closing.from >= start ? closing.from : to
      const title = text.slice(start, end)
      const heading = createElement(
        compact ? 'strong' : 'h' + name.at(-1),
        { key: from },
        inline(node, end - title.trimStart().length, start + title.trimEnd().length),
      )
      return compact && node.nextSibling ? <span key={from}>{heading} </span> : heading
    }
    if (compact && node.type.is('Block')) {
      if (name === 'CodeBlock' || name === 'FencedCode') return literal(from, to)
      return (
        <span key={from}>
          {inline(node)}
          {node.nextSibling && ' '}
        </span>
      )
    }
    switch (name) {
      case 'Paragraph':
        return <p key={from}>{inline(node)}</p>
      case 'Formula':
        return <Formula key={from + raw} part={formulas.get(from)!} text={raw} choose={onFormula} />
      case 'Emphasis':
        return <em key={from}>{inline(node)}</em>
      case 'StrongEmphasis':
        return <strong key={from}>{inline(node)}</strong>
      case 'Strikethrough':
        return <del key={from}>{inline(node)}</del>
      case 'BulletList':
        return <ul key={from}>{childBlocks()}</ul>
      case 'OrderedList':
        return (
          <ol key={from} start={parseInt(raw, 10)}>
            {childBlocks()}
          </ol>
        )
      case 'ListItem':
        return <li key={from}>{childBlocks()}</li>
      case 'Task':
        return <p key={from}>{inline(node)}</p>
      case 'TaskMarker':
        return literal(from, to, raw === '[ ]' ? '☐' : '☑')
      case 'HorizontalRule':
        return <hr key={from} />
      case 'Blockquote':
        return <blockquote key={from}>{childBlocks()}</blockquote>
      case 'HardBreak':
        return <br key={from} />
      case 'Escape':
        return literal(/[()[\]]/.test(raw) ? from : from + 1, to)
      case 'Entity': {
        const decoded = new DOMParser().parseFromString(raw, 'text/html').body.textContent
        return literal(from, to, decoded || raw)
      }
      case 'FencedCode':
      case 'CodeBlock':
        return (
          <pre key={from}>
            <code>{node.getChildren('CodeText').map((n) => literal(n.from, n.to))}</code>
          </pre>
        )
      case 'InlineCode': {
        const start = node.firstChild!.to,
          end = node.lastChild!.from
        const space = /^ .+ $/s.test(text.slice(start, end)) && !!text.slice(start, end).trim()
        return <code key={from}>{literal(start + Number(space), end - Number(space))}</code>
      }
      case 'Link':
      case 'Autolink':
      case 'URL': {
        const url = name === 'URL' ? node : node.getChild('URL')
        const href = url && sourceUrl(text.slice(url.from, url.to))
        if (!href) return literal(from, to)
        const marks = node.getChildren('LinkMark')
        const label = name === 'Link' ? inline(node, marks[0].to, marks[1].from) : literal(url.from, url.to)
        if (!links || (onFormula && node.getChild('Formula'))) return <span key={from}>{label}</span>
        return (
          <a key={from} href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        )
      }
      case 'Table': {
        const delimiter = node.getChild('TableDelimiter')!
        const alignment = text
          .slice(delimiter.from, delimiter.to)
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((s) => s.trim())
        return (
          <div className="rich-table" key={from}>
            <table>
              <thead>{row(node.getChild('TableHeader')!, alignment)}</thead>
              <tbody>{node.getChildren('TableRow').map((n) => row(n, alignment))}</tbody>
            </table>
          </div>
        )
      }
      case 'QuoteMark':
      case 'ListMark':
      case 'EmphasisMark':
      case 'StrikethroughMark':
        return null
      default:
        return literal(from, to)
    }
  }
  const Container = compact ? 'span' : 'div'
  return (
    <>
      <Container
        className={compact ? 'rich-label' : 'rich-text'}
        ref={(el) => {
          if (el) sources.set(el, text)
        }}
        onCopy={(e) => {
          if (onFormula) return
          const range = sourceRange(e.currentTarget)
          if (!range) return
          e.preventDefault()
          e.clipboardData.setData('text/plain', text.slice(range.start, range.end))
        }}
      >
        {blocks.map(element)}
      </Container>
      {after}
    </>
  )
})
