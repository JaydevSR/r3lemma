import { useRef, useState } from 'react'
import { BookOpenCheck, CircleHelp, ChevronDown, GitBranch } from 'lucide-react'
import { Modal } from '../Dialogs'
import { root } from '../workspace'
import type { Item } from '../model'
import { changedSource, keptForAnswer, keepPassage, matchingSource } from './passages'
import { useLocalEdit, type Context } from './useLocalEdit'
import type { Material, Fork } from './types'
import { Correction, Proposals, SavedPassages } from './Corrections'
import { ResearchAction, labels, type Action } from './ResearchActions'
import { ResultEvidence } from '../ResultEvidence'
import { desktop } from '../platform/desktop'
import { answerMenu } from '../desktop/menus'
import { passageAt, readPassage, selectRange, uniqueStart, type Passage } from './quote'
import { RichText } from '../RichText'
import { hasMath } from './math'
import { MathReader } from './MathReader'
import { CopyTable } from './CopyTable'

import { materials, passageLocation, PassageEvidence } from './PassageEvidence'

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
  const records = new Map(doc.items.map((i) => [i.id, i]))
  const source = (m: Material) => (m.revision ? records.get(m.id) : matchingSource(doc, m, c.turn.id))
  const file = (m: Material) =>
    !m.revision && !source(m) ? c.session.memory.evidenceFiles.get(c.project.id + '/' + m.id) : undefined
  const [watch, setWatch] = useState(() => supplied.filter((m) => file(m)?.watch).map((m) => m.id))
  const same = new Set(
    supplied.flatMap((m) => {
      const item = source(m)
      return item && !changedSource(item, m) ? [item.id] : []
    }),
  )
  function issue(m: Material) {
    const current = source(m)
    if (!current) return m.revision ? 'Original source unavailable' : ''
    if (current.id === destination) return 'This is the destination section'
    return changedSource(current, m) ? 'Changed · check the current record below' : ''
  }
  const [selected, select] = useState<string[]>(() =>
    supplied.length === 1 && !issue(supplied[0]) ? ['supplied/' + supplied[0].id] : [],
  )
  const candidates: Material[] = [
    ...supplied,
    ...doc.items
      .filter(
        (i) =>
          i.id !== destination &&
          (['Data', 'Code', 'Reference', 'Literature', 'Note', 'Theory', 'Result'].includes(i.kind) ||
            supplied.some((m) => m.id === i.id && m.revision)) &&
          !same.has(i.id),
      )
      .map((i) => ({
        id: i.id,
        title: i.title,
        text: i.summary || i.citation || i.objective,
        locator: i.locator ?? '',
        revision: i.updated,
      })),
  ]
  const key = (m: Material) => (supplied.includes(m) ? 'supplied/' : 'current/') + m.id
  const chosen = candidates.filter((m) => selected.includes(key(m)) && !issue(m))
  const disabled = busy || !text.trim() || (!destination && !name.trim())
  async function keep(sources: Material[]) {
    const files = sources.flatMap((m) => (watch.includes(m.id) && file(m)?.binding) || [])
    const updated = await save(
      () => keepPassage(doc, c.turn, text, destination, name, sources, c.run?.id),
      proposal?.index !== undefined ? { runId: c.run!.id, index: proposal.index, accepted: true } : undefined,
      undefined,
      files,
    )
    if (updated && c.anchor && text === c.quote) {
      const previous = new Set(keptForAnswer(doc, c.turn.id, c.run?.id).map((k) => k.passage.id))
      const added = keptForAnswer(updated.document, c.turn.id, c.run?.id).find((k) => !previous.has(k.passage.id))
      if (added) c.session.memory.keptOrigins.set(c.project.id + '/' + added.passage.id, c.anchor)
    }
  }
  return (
    <Modal title="Use in draft" close={busy ? undefined : close}>
      <div className="dialog-stack material-box keep-passage" data-unsaved={text !== c.quote || busy}>
        <div className="dialog-stack material-scroll">
          <div>
            <strong>{proposal ? 'Suggested wording' : passageLocation(c)}</strong>
            <p>Save a copy in a project section. The original answer stays unchanged.</p>
            {text !== c.quote && (
              <details>
                <summary>Original wording</summary>
                <div className="ws-quote">
                  <RichText>{c.quote}</RichText>
                </div>
              </details>
            )}
          </div>
          <label className="ws-field">
            Wording
            <textarea rows={4} data-focus value={text} onChange={(e) => edit(e.target.value)} />
          </label>
          <div className="passage-destination">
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
          </div>
          <div>
            <strong>Confirm the evidence for this wording</strong>
            <p>Saving with a source asserts support. Save text only to leave support open.</p>
          </div>
          {!candidates.length && (
            <p>No recorded source is available. You can still keep the text and its origin.</p>
          )}
          {candidates.map((m) => {
            const current = source(m)
            const id = key(m)
            const problem = issue(m)
            const checked = !problem && selected.includes(id)
            return (
              <div className="passage-source" key={id}>
                <label className="ws-choice">
                  <input
                    type="checkbox"
                    disabled={!!problem || busy}
                    checked={checked}
                    onChange={(e) =>
                      select(e.target.checked ? [...selected, id] : selected.filter((s) => id !== s))
                    }
                  />
                  {m.title} {m.locator}
                </label>
                <small>
                  {problem ||
                    (m.revision
                      ? 'Project revision · ' + m.revision
                      : current
                        ? 'Saved Data · ' + current.updated
                        : 'Save this excerpt as a new Data item')}
                </small>
                {checked && file(m) && (
                  <label className="ws-choice">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={watch.includes(m.id)}
                      onChange={(e) => setWatch(e.target.checked ? [...watch, m.id] : watch.filter((x) => x !== m.id))}
                    />
                    Check for file changes on this device. The path stays local. The project keeps the checksum.
                  </label>
                )}
                {checked && !m.revision && /^Lines \d+–\d+$/.test(m.locator) && !current?.versions?.length &&
                  !watch.includes(m.id) && <small>Snapshot only. Record a version on the Data item to check the file later.</small>}
                {checked ? (
                  <div className="ws-quote" tabIndex={0}>
                    <RichText>{m.text}</RichText>
                  </div>
                ) : (
                  <details>
                    <summary>{problem ? 'Check recorded wording' : 'Review source'}</summary>
                    <div className="ws-quote" tabIndex={0}>
                      <RichText>{m.text}</RichText>
                    </div>
                  </details>
                )}
              </div>
            )
          })}
          <p>
            Kept text and confirmed evidence become project material and may appear in JSON. The rest of the
            discussion stays private.
          </p>
        </div>
        <div className="material-footer">
          {error && <p role="alert">{error}</p>}
          <div className="ws-actions">
            <small>
              {destination ? sections.find((i) => i.id === destination)?.title : name} · {chosen.length} selected
            </small>
            <button className="ws-btn" disabled={disabled} onClick={() => keep([])}>
              Save text only
            </button>
            {candidates.length > 0 && (
              <button className="ws-btn primary" disabled={disabled || !chosen.length} onClick={() => keep(chosen)}>
                {chosen.length > 1 ? 'Save with these sources' : 'Save with this source'}
              </button>
            )}
          </div>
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
  const [action, show] = useState<'inspect' | 'keep' | 'more' | 'assumption' | 'promote' | 'select' | 'math'>()
  const answer = useRef<HTMLDivElement>(null)
  const passage = useRef<HTMLTextAreaElement>(null)
  const [selectionError, report] = useState('')
  const [copyError, copyFailed] = useState('')
  const [research, act] = useState<Action>()
  const [busy, lock] = useState(false)
  const [correction, correct] = useState<{ target: Item; choose?: boolean }>()
  const c = { ...context, quote: selected || context.answer, anchor: selection?.anchor }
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
      <div className="answer-frame">
        {action === 'inspect' && <span aria-hidden className="passage-rule" />}
        <div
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
          <RichText>{c.answer}</RichText>
        </div>
      </div>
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
          <button className="ws-btn compact quiet" onClick={() => setSelection(undefined)}>
            Selected text ×
          </button>
        )}
        <button className="ws-btn compact quiet" data-reading onClick={() => show('inspect')}>
          <CircleHelp />
          Why?
        </button>
        <button className="ws-btn compact quiet" data-reading onClick={() => show('keep')}>
          <BookOpenCheck />
          Use in draft
        </button>
        <button className="ws-btn compact quiet" onClick={() => c.explore(origin)}>
          <GitBranch aria-hidden /> Explore
        </button>
        <button
          className="ws-btn compact quiet"
          aria-expanded={action === 'more'}
          onClick={() => show(action === 'more' ? undefined : 'more')}
        >
          More
          <ChevronDown />
        </button>
        {action === 'more' && (
          <div className="answer-menu ws-reveal">
            <div role="group" aria-label="Read and copy">
              <small>Read &amp; copy</small>
              <CopyTable answer={c.answer} />
              {hasMath(c.answer) && (
                <button className="ws-btn" onClick={() => show('math')}>
                  Read math
                </button>
              )}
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
            </div>
            <div role="group" aria-label="Follow up">
              <small>Follow up</small>
              <button className="ws-btn" onClick={() => askAbout(selection)}>
                Ask about this
              </button>
              <button className="ws-btn" onClick={() => show('assumption')}>
                What if?
              </button>
              <button
                className="ws-btn"
                onClick={() => {
                  close()
                  act({ kind: 'investigate' })
                }}
              >
                Defer a task
              </button>
            </div>
            <div role="group" aria-label="Keep and cite">
              <small>Keep &amp; cite</small>
              <button
                className="ws-btn"
                onClick={() => {
                  setSelection(undefined)
                  show('keep')
                }}
              >
                Keep full answer
              </button>
              {(['remember', 'cite'] as const).map((kind) => (
                <button
                  key={kind}
                  className="ws-btn"
                  onClick={() => {
                    close()
                    act({ kind })
                  }}
                >
                  {labels[kind]}
                </button>
              ))}
              {native && !finding && (
                <button className="ws-btn" onClick={() => show('promote')}>
                  Promote to finding
                </button>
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
            </div>
            <div role="group" aria-label="Review and revise">
              <small>Review &amp; revise</small>
              {native && (
                <button
                  className="ws-btn"
                  onClick={() => {
                    close()
                    c.navigation.review({ kind: 'delegate', runId: c.run!.id, taskId: c.turn.id, quote: c.quote })
                  }}
                >
                  Challenge
                </button>
              )}
              <button
                className="ws-btn"
                disabled={!c.project.document.items.some((i) => i.kind === 'Result')}
                onClick={() => {
                  close()
                  act({ kind: 'object' })
                }}
              >
                Raise an objection
              </button>
              <button
                className="ws-btn"
                onClick={() => {
                  show(undefined)
                  const data = c.project.document.items.filter((i) => i.kind === 'Data')
                  if (data.length) correct({ target: data[0], choose: data.length > 1 })
                }}
                disabled={!c.project.document.items.some((i) => i.kind === 'Data')}
              >
                Correct a value
              </button>
            </div>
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
          <RichText>{n.text}</RichText>
        </details>
      ))}
      {finding && (
        <button
          className="ws-btn"
          onClick={() =>
            c.navigation.open(finding, {
              turnId: c.turn.id,
              quote: selected,
              anchor: selection?.anchor,
              runId: run ?? undefined,
            })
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
      <SavedPassages c={c} correct={(target) => correct({ target })} />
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
              Keep this original answer as a Result in review. Its text will be included in project exports. Its
              private request stays in the conversation.
            </p>
            <div className="ws-quote">
              <RichText>{c.answer}</RichText>
            </div>
            {materials(c).map((m) => (
              <details key={m.id}>
                <summary>
                  {m.title} {m.locator} · {m.revision ?? 'Recorded excerpt'}
                </summary>
                <div className="ws-quote">
                  <RichText>{m.text}</RichText>
                </div>
              </details>
            ))}
            <ResultEvidence
              revision={c.project.revision}
              conversation
              projectId={c.project.id}
              runId={c.run!.id}
              taskId={c.turn.id}
              open={(id) => {
                close()
                c.navigation.open(id, {
                  turnId: c.turn.id,
                  quote: selected,
                  anchor: selection?.anchor,
                  runId: run ?? undefined,
                })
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
      {correction && (
        <Correction
          c={c}
          target={correction.target}
          choose={correction.choose}
          close={() => correct(undefined)}
        />
      )}
      {action === 'inspect' && <PassageEvidence c={c} answer={answer} close={close} keep={() => show('keep')} />}
      {action === 'select' && (
        <Modal title="Select answer text" close={close}>
          <div className="dialog-stack">
            <p>Highlight part of the original answer, or enter the exact passage below.</p>
            <textarea
              readOnly
              rows={6}
              aria-label="Original answer"
              value={c.answer}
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
            <div className="ws-quote">
              <RichText>{c.quote}</RichText>
            </div>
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
