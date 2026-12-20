import { useRef, useState } from 'react'
import { BookOpenCheck, CircleHelp, ChevronDown } from 'lucide-react'
import { Modal } from '../Dialogs'
import { root } from '../workspace'
import { assessment } from '../review'
import { readable } from '../impact'
import type { Item } from '../model'
import { kept, keepPassage, matchingSource } from './passages'
import { useLocalEdit, type Context } from './useLocalEdit'
import type { Material, Fork } from './types'
import { Correction, Proposals, SavedPassages } from './Corrections'
import { ResearchAction, labels, type Action } from './ResearchActions'
import { ResultEvidence } from '../ResultEvidence'
import { desktop } from '../platform/desktop'
import { answerMenu } from '../desktop/menus'
import { passageAt, readPassage, selectRange, uniqueStart, type Passage } from './quote'
import { MathReader } from './MathReader'
import { CopyTable } from './CopyTable'

function materials(c: Context): Material[] {
  return c.run?.chat?.materials ?? c.turn.excerpts.map((e) => ({ ...e, revision: null }))
}

function Inspect({ c, close }: { c: Context; close: () => void }) {
  const doc = c.project.document
  const support = kept(doc, c.turn.id).flatMap(({ item, passage }) =>
    assessment(item).inputs.filter((i) => passage.dependencies.includes(i.id)),
  )
  const supplied = materials(c)
  return (
    <Modal title="Why?" close={close}>
      <div className="dialog-stack">
        <strong>{c.run ? 'Recorded answer' : 'Externally supplied · unverified'}</strong>
        <div className="ws-quote">{c.quote}</div>
        {c.quote !== c.answer && (
          <details>
            <summary>Full answer</summary>
            <div className="ws-quote">{c.answer}</div>
          </details>
        )}
        <details>
          <summary>{c.run ? 'Recorded request' : 'Supplied question and excerpts'}</summary>
          <pre className="ws-quote">
            {c.run?.attempts[0].request.text ??
              [c.turn.question, ...supplied.map((m) => [m.title, m.locator, m.text].join('\n'))].join('\n\n')}
          </pre>
        </details>
        <p>
          {c.run
            ? 'These sources were sent with the question. A citation applies to the reply as a whole.'
            : 'The external agent’s actual inputs, model and citations are unknown.'}{' '}
          Inclusion alone does not establish support.
        </p>
        {!supplied.length && <p>No source excerpts recorded.</p>}
        {supplied.map((m) => {
          const item = matchingSource(doc, m, c.turn.id)
          const cited = c.run?.chat?.citations.some((s) => s.id === m.id && s.locator === m.locator)
          const changed =
            item &&
            ((m.revision ? item.updated !== m.revision : item.summary !== m.text) ||
              item.title !== m.title ||
              (item.locator ?? '') !== m.locator)
          return (
            <div key={m.id} className="inspect-source">
              <strong>{m.title}</strong> {m.locator}
              <p>
                {c.run ? (cited ? 'Cited in reply' : 'Sent · no recorded citation') : 'Supplied with answer'}{' '}
                · {m.revision ?? 'No verified project revision'}
              </p>
              <div className="ws-quote">{m.text}</div>
              {changed && (
                <>
                  <strong>Current record · {item.updated}</strong>
                  <p>
                    {item.title} {item.locator}
                  </p>
                  <div className="ws-quote">{item.summary}</div>
                </>
              )}
              {item ? (
                <button
                  className="ws-btn"
                  onClick={() => {
                    close()
                    c.navigation.open(item.id, { turnId: c.turn.id, quote: c.quote })
                  }}
                >
                  Open {item.title}
                </button>
              ) : (
                m.revision && <p>Original source unavailable in this project.</p>
              )}
            </div>
          )
        })}
        <strong>Confirmed support</strong>
        {support.length ? (
          support.map((s) => (
            <div key={s.id}>
              {s.title} · {s.locator} · {s.revision}
              <div className="ws-quote">{s.quote}</div>
              <details>
                <summary>Evidence when confirmed</summary>
                <div className="ws-quote">{readable(s.recorded)}</div>
              </details>
            </div>
          ))
        ) : (
          <p>No support confirmed for a passage from this answer.</p>
        )}
        <div className="ws-actions">
          <button
            className="ws-btn"
            onClick={() => {
              c.prepare({
                question: 'Explain the reasoning and the evidence for this passage.\n\n' + c.quote,
              })
              close()
            }}
          >
            Ask for an explanation
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Keep({ c, close, proposal }: { c: Context; close: () => void; proposal?: Action }) {
  const { snapshot, busy, error, save } = useLocalEdit(c, close)
  const doc = snapshot.document
  const sections = doc.items.filter((i) => i.kind === 'Section')
  const preferred =
    sections.find((i) => i.id === c.navigation.section && i.id !== root(doc).id) ??
    sections.find((i) => i.passages?.length)
  const [destination, setDestination] = useState(preferred?.id ?? '')
  const [name, rename] = useState('Manuscript')
  const [text, edit] = useState(proposal?.suggestion?.text ?? c.quote)
  const supplied = materials(c)
  const [selected, select] = useState<string[]>(() => (supplied.length === 1 ? [supplied[0].id] : []))
  const candidates = [
    ...supplied,
    ...doc.items
      .filter(
        (i) =>
          i.id !== destination &&
          ['Data', 'Code', 'Reference', 'Literature', 'Note', 'Theory', 'Result'].includes(i.kind) &&
          !supplied.some(
            (m) =>
              (m.id === i.id && m.revision === i.updated) ||
              (i.excerptOrigin?.turnId === c.turn.id &&
                i.excerptOrigin.excerptId === m.id &&
                m.text === i.summary),
          ),
      )
      .map((i) => ({
        id: i.id,
        title: i.title,
        text: i.summary || i.citation || i.objective,
        locator: i.locator ?? '',
        revision: i.updated,
      })),
  ]
  const key = (m: Material) =>
    m.revision && supplied.some((s) => s.id === m.id && s.revision !== m.revision)
      ? m.id + '/' + m.revision
      : m.id
  const chosen = candidates.filter((m) => selected.includes(key(m)))
  const disabled = busy || !text.trim() || (!destination && !name.trim())
  function keep(sources: Material[]) {
    void save(
      () => keepPassage(doc, c.turn, text, destination, name, sources),
      proposal?.index !== undefined ? { runId: c.run!.id, index: proposal.index, accepted: true } : undefined,
    )
  }
  return (
    <Modal title="Use in draft" close={busy ? undefined : close}>
      <div className="dialog-stack" data-unsaved={text !== c.quote || busy}>
        <label className="ws-field">
          Wording
          <textarea rows={4} data-focus value={text} onChange={(e) => edit(e.target.value)} />
        </label>
        <label className="ws-field">
          Destination
          <select value={destination} onChange={(e) => setDestination(e.target.value)}>
            <option value="">Create a section</option>
            {sections.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}
              </option>
            ))}
          </select>
        </label>
        {!destination && (
          <label className="ws-field">
            Section name
            <input value={name} onChange={(e) => rename(e.target.value)} />
          </label>
        )}
        <strong>Confirm the evidence for this wording</strong>
        {!candidates.length && (
          <p>No recorded source is available. You can still keep the text and its origin.</p>
        )}
        {candidates.map((m) => {
          const current = matchingSource(doc, m, c.turn.id)
          const id = key(m)
          const checked = selected.includes(id)
          return (
            <div className="inspect-source" key={id}>
              <label className="ws-choice">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    select(e.target.checked ? [...selected, id] : selected.filter((s) => id !== s))
                  }
                />
                {m.title} {m.locator}
              </label>
              <small>
                {m.revision
                  ? 'Project revision · ' + m.revision
                  : current
                    ? 'Saved Data · ' + current.updated
                    : 'Save this excerpt as a new Data item'}
              </small>
              {checked && <div className="ws-quote">{m.text}</div>}
            </div>
          )
        })}
        <p>
          Kept text and confirmed evidence become project material and may appear in JSON. The rest of the
          discussion stays private.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <button className="ws-btn" disabled={disabled} onClick={() => keep([])}>
            Save text only
          </button>
          {candidates.length > 0 && (
            <button
              className="ws-btn primary"
              disabled={disabled || !chosen.length}
              onClick={() => keep(chosen)}
            >
              {chosen.length > 1 ? 'Save with these sources' : 'Save with this source'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function AnswerActions({
  context,
  ask,
  onPassage,
}: {
  context: Omit<Context, 'quote'>
  ask: (quote: Fork) => void
  onPassage: (text?: string) => void
}) {
  const [selection, selectPassage] = useState<Passage>()
  function setSelection(next?: Passage) {
    selectPassage(next)
    onPassage(next?.quote)
  }
  const selected = selection?.quote ?? ''
  const manual = useRef<Passage>(undefined)
  const run = context.run?.id ?? null
  const origin = {
    turnId: context.turn.id,
    ...(selection ?? passageAt(context.answer, run, 0, context.answer.length)!),
  }
  const [action, show] = useState<
    'inspect' | 'keep' | 'more' | 'assumption' | 'promote' | 'select' | 'math'
  >()
  const answer = useRef<HTMLParagraphElement>(null)
  const passage = useRef<HTMLTextAreaElement>(null)
  const [selectionError, report] = useState('')
  const [copyError, copyFailed] = useState('')
  const [research, act] = useState<Action>()
  const [busy, lock] = useState(false)
  const [target, correct] = useState<Item>()
  const c = { ...context, quote: selected || context.answer }
  const finding = c.run?.attempts[0].findingId
  const reviews = c.history.filter(
    (r) => r.delegatedFrom?.runId === c.run?.id && r.delegatedFrom?.taskId === c.turn.id,
  )
  const notes = c.project.journal.organization.notes.filter((n) => n.turnId === c.turn.id)
  const native = c.run?.chat && c.run.state === 'Completed' && !c.run.delegatedFrom
  const close = () => show(undefined)
  function askAbout(current?: Passage) {
    if (!current) {
      manual.current = undefined
      report('Choose text within one answer to ask about it.')
      show('select')
      return
    }
    close()
    ask({ turnId: c.turn.id, ...current })
  }
  function readSelection(e: React.SyntheticEvent<HTMLElement>) {
    const current = window.getSelection()
    if (current?.isCollapsed && e.type === 'keyup') return
    setSelection(readPassage(e.currentTarget, c.answer, run))
  }
  return (
    <>
      <p
        ref={answer}
        className="answer"
        data-run={run ?? ''}
        tabIndex={0}
        onMouseUp={readSelection}
        onKeyUp={readSelection}
        onTouchEnd={readSelection}
        onContextMenu={(e) => {
          const current = readPassage(e.currentTarget, c.answer, run)
          const text = current?.quote ?? ''
          copyFailed('')
          answerMenu(
            e,
            text,
            c.answer,
            (next) => {
              setSelection(current)
              if (next === 'ask') askAbout(current)
              else show(next)
            },
            copyFailed,
          )
        }}
      >
        {c.answer}
      </p>
      {copyError && <p role="alert">{copyError}</p>}
      {action === 'math' && (
        <MathReader
          answer={c.answer}
          run={run}
          close={close}
          choose={(selection) => {
            close()
            setSelection(selection)
            requestAnimationFrame(() => {
              if (answer.current) selectRange(answer.current, selection.anchor.start, selection.quote)
            })
          }}
        />
      )}
      <div className="answer-actions">
        {selected && (
          <button className="ws-btn" onClick={() => setSelection(undefined)}>
            Selected text ×
          </button>
        )}
        <button className="ws-btn" onClick={() => show('inspect')}>
          <CircleHelp />
          Why?
        </button>
        <button className="ws-btn" onClick={() => show('keep')}>
          <BookOpenCheck />
          Use in draft
        </button>
        <button className="ws-btn" onClick={() => c.explore(origin)}>
          Explore
        </button>
        <button
          className="ws-btn"
          aria-expanded={action === 'more'}
          onClick={() => show(action === 'more' ? undefined : 'more')}
        >
          More
          <ChevronDown />
        </button>
        {action === 'more' && (
          <div className="answer-menu">
            <CopyTable answer={c.answer} />
            {(c.answer.includes('$') || c.answer.includes('\\(') || c.answer.includes('\\[')) && (
              <button className="ws-btn" onClick={() => show('math')}>
                Read math
              </button>
            )}
            <button className="ws-btn" onClick={() => askAbout(selection)}>
              Ask about this
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                report('')
                manual.current = selection
                show('select')
              }}
            >
              Select answer text
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                setSelection(undefined)
                show('inspect')
              }}
            >
              Inspect full answer
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                setSelection(undefined)
                show('keep')
              }}
            >
              Keep full answer
            </button>
            <button className="ws-btn" onClick={() => show('assumption')}>
              What if?
            </button>
            {(['remember', 'investigate', 'cite', 'object'] as const).map((kind) => (
              <button
                key={kind}
                className="ws-btn"
                disabled={kind === 'object' && !c.project.document.items.some((i) => i.kind === 'Result')}
                onClick={() => {
                  close()
                  act({ kind })
                }}
              >
                {labels[kind]}
              </button>
            ))}
            {native && (
              <>
                {!finding && (
                  <button className="ws-btn" onClick={() => show('promote')}>
                    Promote to finding
                  </button>
                )}
                <button
                  className="ws-btn"
                  onClick={() => {
                    close()
                    c.navigation.review({
                      kind: 'delegate',
                      runId: c.run!.id,
                      taskId: c.turn.id,
                      quote: c.quote,
                    })
                  }}
                >
                  Challenge
                </button>
              </>
            )}
            {c.turn.externalAnswer && (
              <button
                className="ws-btn"
                onClick={() => {
                  close()
                  act({ kind: 'external' })
                }}
              >
                Document external answer
              </button>
            )}
            <button
              className="ws-btn"
              onClick={() => {
                show(undefined)
                correct(c.project.document.items.find((i) => i.kind === 'Data'))
              }}
              disabled={!c.project.document.items.some((i) => i.kind === 'Data')}
            >
              Correct a value
            </button>
          </div>
        )}
      </div>
      {notes.map((n) => (
        <details key={n.id}>
          <summary>
            {n.scope === 'private'
              ? 'Private note'
              : n.scope === 'project'
                ? 'Project guidance'
                : 'Discussion guidance'}
          </summary>
          <p>{n.text}</p>
        </details>
      ))}
      {finding && (
        <button
          className="ws-btn"
          onClick={() =>
            c.navigation.open(finding, { turnId: c.turn.id, quote: selected, anchor: selection?.anchor })
          }
        >
          Open linked finding
        </button>
      )}
      {reviews.map((r) => (
        <button key={r.id} className="ws-btn" onClick={() => c.navigation.runs(r.id, c.turn.id)}>
          Independent review · {r.state}
        </button>
      ))}
      <SavedPassages c={c} correct={correct} />
      <Proposals c={c} expanded={action === 'more'} act={act} />
      {research?.kind === 'draft' ? (
        <Keep c={c} proposal={research} close={() => act(undefined)} />
      ) : (
        research && <ResearchAction c={c} action={research} close={() => act(undefined)} />
      )}
      {action === 'promote' && native && (
        <Modal title="Promote to finding" close={busy ? undefined : close}>
          <div className="dialog-stack">
            <p>
              Keep this original answer as a Result in review. Its text will be included in project exports.
              Its private request stays in the conversation.
            </p>
            <div className="ws-quote">{c.answer}</div>
            {materials(c).map((m) => (
              <details key={m.id}>
                <summary>
                  {m.title} {m.locator} · {m.revision ?? 'Recorded excerpt'}
                </summary>
                <div className="ws-quote">{m.text}</div>
              </details>
            ))}
            <ResultEvidence
              conversation
              projectId={c.project.id}
              runId={c.run!.id}
              taskId={c.turn.id}
              open={(id) => {
                close()
                c.navigation.open(id, { turnId: c.turn.id, quote: selected, anchor: selection?.anchor })
              }}
              disabled={busy || c.session.activity.latest?.state === 'Working'}
              promote={async (digest) => {
                lock(true)
                c.session.lock(true)
                try {
                  const result = await desktop.promote(c.project.id, c.run!.id, c.turn.id, digest)
                  c.session.activity.promoted(result)
                  close()
                } finally {
                  lock(false)
                  c.session.lock(false)
                }
              }}
            />
          </div>
        </Modal>
      )}
      {target && (
        <Correction
          c={c}
          target={target}
          choose={c.project.document.items.filter((i) => i.kind === 'Data').length > 1}
          close={() => correct(undefined)}
        />
      )}
      {action === 'inspect' && <Inspect c={c} close={close} />}
      {action === 'select' && (
        <Modal title="Select answer text" close={close}>
          <div className="dialog-stack">
            <p>Highlight part of the original answer, or enter the exact passage below.</p>
            <textarea
              readOnly
              rows={6}
              aria-label="Original answer"
              value={c.answer}
              onKeyDown={(e) => {
                // In WebView2 Ctrl+End can scroll a read-only textarea without moving its caret.
                if (
                  !(e.ctrlKey || e.metaKey) ||
                  e.nativeEvent.isComposing ||
                  e.altKey ||
                  (e.key !== 'End' && e.key !== 'Home')
                )
                  return
                e.preventDefault()
                const el = e.currentTarget
                const to = e.key === 'Home' ? 0 : el.value.length
                const from = e.shiftKey
                  ? el.selectionDirection === 'backward'
                    ? el.selectionEnd
                    : el.selectionStart
                  : to
                el.setSelectionRange(
                  Math.min(from, to),
                  Math.max(from, to),
                  from > to ? 'backward' : 'forward',
                )
                el.scrollTop = to ? el.scrollHeight : 0
              }}
              onSelect={(event) => {
                const el = event.currentTarget
                if (passage.current && el.selectionEnd > el.selectionStart) {
                  passage.current.value = el.value.slice(el.selectionStart, el.selectionEnd)
                  manual.current = passageAt(c.answer, run, el.selectionStart, el.selectionEnd)
                  report('')
                }
              }}
            />
            <label className="ws-field">
              Selected passage
              <textarea
                rows={3}
                data-focus
                ref={passage}
                defaultValue={selected}
                onChange={() => {
                  manual.current = undefined
                  report('')
                }}
              />
            </label>
            {selectionError && <p role="alert">{selectionError}</p>}
            <button
              className="ws-btn primary"
              onClick={() => {
                const quote = passage.current!.value
                if (!quote.trim()) {
                  report('Select part of the answer first.')
                  return
                }
                if (!c.answer.includes(quote)) {
                  report('The passage must match the original answer exactly.')
                  return
                }
                const start = uniqueStart(c.answer, quote)
                const exact =
                  manual.current?.quote === quote
                    ? manual.current
                    : passageAt(c.answer, run, start, start + quote.length)
                if (!exact) {
                  report(
                    'This passage occurs more than once. Highlight the intended occurrence in Original answer.',
                  )
                  return
                }
                setSelection(exact)
                close()
              }}
            >
              Use selected text
            </button>
          </div>
        </Modal>
      )}
      {action === 'assumption' && (
        <Modal title="What if?" close={close}>
          <form
            className="dialog-stack"
            onSubmit={(e) => {
              e.preventDefault()
              const text = String(new FormData(e.currentTarget).get('assumption')).trim()
              if (text) {
                close()
                c.explore({ ...origin, alternative: text }, 'How would this change the conclusion?')
              }
            }}
          >
            <div className="ws-quote">{c.quote}</div>
            <label className="ws-field">
              Temporary assumption
              <textarea data-focus required name="assumption" rows={4} />
            </label>
            <p>Only this side discussion will use the replacement. The parent stays unchanged.</p>
            <button className="ws-btn primary">Open side question</button>
          </form>
        </Modal>
      )}
      {action === 'keep' && <Keep c={c} close={close} />}
    </>
  )
}
