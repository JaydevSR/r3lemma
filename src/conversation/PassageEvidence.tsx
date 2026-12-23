import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Modal } from '../Dialogs'
import { move } from '../motion'
import { readable } from '../impact'
import { destination } from '../ProviderChoice'
import { changedSource, keptForAnswer, matchingSource, passageStatus } from './passages'
import { readLine, restoreLine } from './readingPosition'
import { selectRange } from './quote'
import { RichText } from '../RichText'
import { sourceText, textRange } from '../sourceRange'
import { answerTables } from './answerTable'
import { RecordTable } from './RecordTable'
import type { Context } from './useLocalEdit'
import type { Jump, Material } from './types'
import './passage-evidence.css'

export function materials(c: Context): Material[] {
  return c.run?.chat?.materials ?? c.turn.excerpts.map((e) => ({ ...e, revision: null }))
}

export function passageLocation(c: Context) {
  if (!c.anchor || c.quote === c.answer) return 'Full answer'
  const line = c.answer.slice(0, c.anchor.start).split(/\r\n|\r|\n/).length
  let occurrence = 0,
    count = 0
  for (let i = c.answer.indexOf(c.quote); i >= 0; i = c.answer.indexOf(c.quote, i + 1)) {
    count++
    if (i === c.anchor.start) occurrence = count
  }
  return 'Line ' + line + (count > 1 ? ' · Occurrence ' + occurrence + ' of ' + count : '')
}

// Highlight the saved source offsets without altering the rendered text.
function useEvidencePanel(c: Context, answer: RefObject<HTMLDivElement | null>) {
  const panel = useRef<HTMLDivElement>(null)
  const origin = useRef<Jump>({
    turnId: c.turn.id,
    quote: c.anchor ? c.quote : '',
    anchor: c.anchor,
    runId: c.run?.id,
  })
  useLayoutEffect(() => {
    const node = answer.current!
    const dialog = panel.current!.closest('dialog')!
    const host = node.closest<HTMLElement>('.conversation')!
    const list = node.closest<HTMLElement>('.discussion-log')!
    const rule = node.parentElement!.querySelector<HTMLElement>('.passage-rule')!
    const initial = origin.current
    initial.line = readLine(list)
    initial.offset = list.scrollTop
    const anchor = initial.anchor
    const range =
      anchor && sourceText(node).slice(anchor.start, anchor.end) === initial.quote
        ? textRange(node, anchor.start, anchor.end)
        : undefined
    if (range && typeof Highlight !== 'undefined') CSS.highlights?.set('statement', new Highlight(range))
    function layout() {
      const rect = host.getBoundingClientRect()
      const wide = rect.width >= 928 && rect.height >= 400
      const width = Math.min(416, Math.round(rect.width * 0.37))
      dialog.toggleAttribute('data-aside', wide)
      host.style.setProperty('--evidence-width', wide ? width + 'px' : '0px')
      if (wide) {
        dialog.style.setProperty('--evidence-top', rect.top + 'px')
        dialog.style.setProperty('--evidence-right', Math.max(0, innerWidth - rect.right) + 'px')
        dialog.style.setProperty('--evidence-height', rect.height + 'px')
      }
      const bounds = node.getBoundingClientRect()
      const box = range?.getBoundingClientRect() ?? bounds
      rule.style.top = box.top - bounds.top + 'px'
      rule.style.height = box.height + 'px'
    }
    layout()
    const trace = move(rule, 'scaleY(0)', 'trace')
    const observer = new ResizeObserver(layout)
    observer.observe(host, { box: 'border-box' })
    observer.observe(node)
    window.addEventListener('resize', layout)
    return () => {
      trace?.cancel()
      observer.disconnect()
      window.removeEventListener('resize', layout)
      CSS.highlights?.delete('statement')
      host.style.removeProperty('--evidence-width')
      if (!restoreLine(list, initial.line)) list.scrollTop = initial.offset ?? 0
    }
  }, [answer])
  return { panel, origin }
}

function MaterialText({ text, title }: { text: string; title: string }) {
  const table = useMemo(() => {
    const [first, second] = answerTables(text).tables
    if (first && !second && first.start === 0 && !text.slice(first.end).trim()) return first
  }, [text])
  const [header, headings] = useState(true)
  const [index, select] = useState<number>()
  const rows = useMemo(() => (header ? table?.rows.slice(1) : table?.rows), [table, header])
  if (!table || !rows)
    return (
      <div className="ws-quote" tabIndex={0}>
        <RichText>{text}</RichText>
      </div>
    )
  return (
    <div className="passage-records">
      <label className="ws-choice">
        <input
          type="checkbox"
          checked={header}
          onChange={(e) => {
            headings(e.target.checked)
            select(undefined)
          }}
        />
        First row contains headings
      </label>
      <RecordTable
        label={title}
        headings={header ? table.rows[0] : undefined}
        rows={rows}
        select={select}
        selected={index === undefined ? undefined : [index, index]}
      />
      {index !== undefined && (
        <div className="ws-quote" role="status">
          Record {index + 1} · {rows[index].join(' · ')}
        </div>
      )}
      <details>
        <summary>Original text · {table.format}</summary>
        <div className="ws-quote" tabIndex={0}>
          {text}
        </div>
      </details>
    </div>
  )
}

export function PassageEvidence({
  c,
  answer,
  close,
  keep,
}: {
  c: Context
  answer: RefObject<HTMLDivElement | null>
  close: () => void
  keep: () => void
}) {
  const doc = c.project.document
  const support = keptForAnswer(doc, c.turn.id, c.run?.id).flatMap((kept) => {
    const { wording, status, support } = passageStatus(doc, c.navigation.concerns, kept)
    return support.map((input) => ({ section: kept.item.title, input, wording, status }))
  })
  const supplied = materials(c)
  const { panel, origin } = useEvidencePanel(c, answer)
  function back() {
    close()
    const { anchor, quote, line } = origin.current
    if (anchor)
      requestAnimationFrame(() => {
        const node = answer.current
        if (!node?.isConnected || document.querySelector('dialog[open]')) return
        if (selectRange(node, anchor.start, quote)) {
          const list = node.closest<HTMLElement>('.discussion-log')
          if (list) restoreLine(list, line)
        }
      })
  }
  function open(id: string) {
    close()
    c.navigation.open(id, origin.current)
  }
  return (
    <Modal title="Why?" close={back}>
      <div className="dialog-stack material-box answer-inspection" ref={panel}>
        <div
          className="dialog-stack material-scroll"
          data-focus
          tabIndex={0}
          role="region"
          aria-label="Passage and evidence"
        >
          <div className="statement">
            <strong>
              {c.run
                ? 'Recorded answer · ' + destination(c.run.attempts[0].model)
                : 'Externally supplied · unverified'}
            </strong>
            <small>{passageLocation(c)}</small>
            <blockquote tabIndex={0}>
              <RichText>{c.quote}</RichText>
            </blockquote>
            {c.quote !== c.answer && (
              <details>
                <summary>Full answer</summary>
                <div className="ws-quote" tabIndex={0}>
                  <RichText>{c.answer}</RichText>
                </div>
              </details>
            )}
            <details>
              <summary>{c.run ? 'Recorded request' : 'Supplied question and excerpts'}</summary>
              <pre className="ws-quote" tabIndex={0}>
                {c.run?.attempts[0].request.text ??
                  [c.turn.question, ...supplied.map((m) => [m.title, m.locator, m.text].join('\n'))].join('\n\n')}
              </pre>
            </details>
          </div>
          <div className="passage-subhead">
            <h3>Supplied context · {supplied.length}</h3>
            <p>
              {c.run
                ? 'A citation applies to the reply as a whole. Inclusion alone does not establish support.'
                : 'The external agent’s actual inputs, model and citations are unknown.'}
            </p>
          </div>
          {!supplied.length && <p>No source excerpts recorded.</p>}
          {supplied.map((m) => {
            const item = matchingSource(doc, m, c.turn.id)
            const cited = c.run?.chat?.citations.some((s) => s.id === m.id && s.locator === m.locator)
            const changed = item && changedSource(item, m)
            return (
              <section key={m.id} className="passage-source">
                <strong>{m.title}</strong>
                {m.locator && <span>{m.locator}</span>}
                <small>
                  {c.run ? (cited ? 'Cited in reply' : 'Sent · no recorded citation') : 'Supplied with answer'} ·{' '}
                  {m.revision ?? 'No verified project revision'}
                </small>
                <MaterialText text={m.text} title={'Recorded · ' + m.title} />
                {changed && (
                  <div className="passage-current">
                    <strong>Current record · {item.updated}</strong>
                    <p>
                      Source changed · {item.title} {item.locator}
                    </p>
                    <MaterialText text={item.summary} title={'Current · ' + item.title} />
                  </div>
                )}
                {item ? (
                  <button className="ws-btn" onClick={() => open(item.id)}>
                    Open {item.title}
                    <ArrowUpRight aria-hidden />
                  </button>
                ) : (
                  <p>
                    {m.revision
                      ? 'Original source unavailable in this project.'
                      : 'Only this excerpt was retained. Check it against the original before citing it.'}
                  </p>
                )}
              </section>
            )
          })}
          <div className="passage-subhead">
            <h3>Saved support · {support.length}</h3>
            {!support.length && <p>No support confirmed for a passage from this answer.</p>}
          </div>
          {support.map(({ input: s, section, wording, status }) => {
            const item = doc.items.find((i) => i.id === s.source)
            return (
              <section className="passage-source" key={s.id}>
                <strong>{section} · {status}</strong>
                <blockquote tabIndex={0}>
                  <RichText>{wording}</RichText>
                </blockquote>
                <span>
                  {item?.title ?? s.title} · {s.locator} · {s.revision}
                </span>
                <details>
                  <summary>Evidence when confirmed</summary>
                  <div className="ws-quote" tabIndex={0}>
                    {readable(s.recorded)}
                  </div>
                </details>
                {!item ? (
                  <p>Source unavailable.</p>
                ) : (
                  status === 'Evidence needs review' && (
                    <button className="ws-btn" onClick={() => open(item.id)}>
                      Recheck changed evidence
                    </button>
                  )
                )}
              </section>
            )
          })}
          <div>
            <button
              className="ws-btn"
              onClick={() => {
                close()
                c.prepare({ question: 'Explain the reasoning and the evidence for this passage.\n\n' + c.quote })
              }}
            >
              Ask for an explanation
            </button>
            <p>Adds a follow-up to your question for review.</p>
          </div>
        </div>
        <div className="material-footer ws-actions">
          <button className="ws-btn quiet" onClick={back}>
            <ArrowLeft aria-hidden />
            Back to answer
          </button>
          <button className="ws-btn primary" onClick={keep}>
            Use in draft
          </button>
        </div>
      </div>
    </Modal>
  )
}
