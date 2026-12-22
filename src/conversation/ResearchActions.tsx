import { RichText } from '../RichText'
import { useState } from 'react'
import { Modal } from '../Dialogs'
import { record } from '../decisions'
import { entry, newItem, uid, type Item, type Project, type Task } from '../model'
import { amend, root } from '../workspace'
import { duplicateReference, sourceUrl } from '../references'
import type { Note, Suggestion } from './types'
import { type Context, useLocalEdit } from './useLocalEdit'

export const labels = {
  remember: 'Remember',
  investigate: 'Defer a task',
  cite: 'Cite a reference',
  object: 'Raise an objection',
  explore: 'Explore',
  correct: 'Correct a value',
  rewrite: 'Review wording',
  draft: 'Use in draft',
  external: 'Document external answer',
}
export type Action = { kind: keyof typeof labels; index?: number; suggestion?: Suggestion }

export function ResearchAction({ c, action, close }: { c: Context; action: Action; close: () => void }) {
  const { kind, suggestion, index } = action
  const { snapshot, save, busy, error } = useLocalEdit(c, close)
  const doc = snapshot.document
  const sections = doc.items.filter((i) => i.kind === 'Section')
  const sources = doc.items.filter((i) => i.kind === 'Reference')
  const results = doc.items.filter((i) => i.kind === 'Result')
  const [section, target] = useState(c.navigation.section || root(doc).id)
  const [scope, setScope] = useState<Note['scope']>('private')
  const [text, set] = useState(suggestion?.text ?? c.quote)
  const [finding, choose] = useState(suggestion?.targetId || (results.length === 1 ? results[0].id : ''))
  const [evidence, note] = useState(kind === 'object' ? (suggestion?.quote ?? '') : '')
  const [correction, propose] = useState('')
  const [title, rename] = useState(kind === 'external' ? 'Externally supplied answer' : '')
  const [url, setUrl] = useState(() =>
    kind === 'cite' ? (sourceUrl(c.turn.question) ?? sourceUrl(c.quote) ?? '') : '',
  )
  const [locator, locate] = useState(kind === 'cite' ? (suggestion?.quote ?? '') : '')
  const [reference, select] = useState(kind === 'cite' ? (suggestion?.targetId ?? '') : '')
  const [questions, edit] = useState(() =>
    kind === 'investigate' && suggestion ? suggestion.text.split(/\r?\n/).filter((q) => q.trim()) : [text],
  )
  const decision = index === undefined ? undefined : { runId: c.run!.id, index, accepted: true }
  const result = results.find((i) => i.id === finding)
  const match = reference
    ? sources.find((i) => i.id === reference)
    : sourceUrl(url) || (title.trim() && !url.trim())
      ? duplicateReference(sources, { title, url, citation: text })
      : undefined
  const duplicate = questions.length === 2 && questions[0].trim() === questions[1].trim()

  function remember() {
    const org = structuredClone(snapshot.journal.organization)
    const exists = org.notes.some((n) => n.scope === scope && n.text === text.trim() && n.turnId === c.turn.id)
    if (!exists) org.notes.push({ id: uid(), text: text.trim(), turnId: c.turn.id, scope })
    void save(undefined, decision, org)
  }
  async function plan(batch: boolean) {
    const tasks: Task[] = questions.map((q) => ({
      id: uid(),
      title: q.trim(),
      details: '',
      depth: 'Targeted investigation',
      selected: batch,
      done: false,
    }))
    const updated = await save(
      () =>
        amend(doc, (p) => {
          const item = p.items.find((i) => i.id === section && i.kind === 'Section')!
          if (tasks.some((t) => item.tasks.some((existing) => !existing.done && existing.title === t.title)))
            throw Error('An unfinished task with this question already exists in this section.')
          item.tasks.push(...tasks)
          item.history.unshift(
            entry(batch ? 'Selected investigations for batch review.' : 'Deferred an investigation.'),
          )
        }),
      decision,
    )
    if (updated && batch) c.navigation.review({ kind: 'selected', taskIds: tasks.map((t) => t.id) })
  }
  function cite() {
    void save(
      () =>
        amend(doc, (p) => {
          const paper = match ?? {
            ...newItem(title.trim(), 'Reference'),
            url: sourceUrl(url) || '',
            citation: text.trim(),
          }
          if (!match) p.items.push(paper)
          if (
            p.links.some(
              (l) =>
                l.from === section &&
                l.to === paper.id &&
                l.label === 'Cites' &&
                (l.locator ?? '') === locator.trim(),
            )
          )
            throw Error('The citation already exists at this location.')
          p.links.push({ id: uid(), from: section, to: paper.id, label: 'Cites', locator: locator.trim() })
          p.items
            .find((i) => i.id === section)!
            .history.unshift(entry('Cited ' + paper.title + ' · ' + locator.trim()))
        }),
      decision,
    )
  }
  function object() {
    void save(
      () =>
        amend(doc, (p) => {
          const item = p.items.find((i) => i.id === finding)!
          if (
            item.reviewLog?.some(
              (d) =>
                d.action === 'Objection' &&
                d.reason === text.trim() &&
                d.evidence === evidence.trim() &&
                d.correction === correction.trim(),
            )
          )
            throw Error('This objection is already recorded.')
          record(item, 'Objection', '', text.trim(), '', evidence.trim(), correction.trim())
        }),
      decision,
    )
  }
  function external() {
    void save(() =>
      amend(doc, (p) => {
        if (p.items.some((i) => i.passages?.some((s) => s.turnId === c.turn.id && s.quote === text.trim())))
          throw Error('This passage is already in the project.')
        const result = newItem(title.trim(), 'Result')
        result.status = 'In review'
        result.summary = text.trim()
        result.passages = [
          { id: uid(), quote: text.trim(), created: result.updated, dependencies: [], turnId: c.turn.id },
        ]
        result.history.unshift(
          entry('Manually documented from an externally supplied answer. No provider or evidence verified.'),
        )
        p.items.push(result)
      }),
    )
  }
  const disabled = busy || !text.trim()
  return (
    <Modal title={labels[kind]} close={busy ? undefined : close}>
      <div className="dialog-stack" data-unsaved={busy || text !== c.quote || !!evidence || !!correction}>
        {['investigate', 'cite'].includes(kind) && (
          <SectionPicker doc={doc} sections={sections} value={section} select={target} />
        )}
        {kind === 'remember' && (
          <>
            <label className="ws-field">
              Remember as
              <select value={scope} onChange={(e) => setScope(e.target.value as Note['scope'])}>
                <option value="private">Private note</option>
                <option value="branch">Guidance for this discussion</option>
                <option value="project">Project guidance</option>
              </select>
            </label>
            <label className="ws-field">
              Text
              <textarea rows={5} data-focus value={text} onChange={(e) => set(e.target.value)} />
            </label>
            <p>
              {scope === 'private'
                ? 'Saved locally. Never included automatically.'
                : scope === 'branch'
                  ? 'Included in follow-ups along this path. You can remove it from any request.'
                  : 'Included in future discussions across this project. You can remove it from any request.'}
            </p>
            <button className="ws-btn primary" disabled={disabled} onClick={remember}>
              {scope === 'private' ? 'Save private note' : 'Confirm guidance'}
            </button>
          </>
        )}
        {kind === 'investigate' && (
          <>
            {questions.map((q, i) => (
              <div key={i}>
                <label className="ws-field">
                  Investigation {i + 1}
                  <textarea
                    data-focus={i === 0 ? true : undefined}
                    rows={3}
                    value={q}
                    onChange={(e) => edit(questions.map((v, j) => (j === i ? e.target.value : v)))}
                  />
                </label>
                <button
                  className="ws-btn"
                  disabled={busy || !q.trim()}
                  onClick={() => {
                    close()
                    c.explore({ turnId: c.turn.id, quote: c.quote, anchor: c.anchor }, q)
                  }}
                >
                  Explore question {i + 1}
                </button>
              </div>
            ))}
            <p>
              Deferred tasks start unfinished and unmarked. Batch review selects just these two tasks for review
              before any work starts.
            </p>
            <div className="ws-actions">
              {questions.length === 1 ? (
                <button className="ws-btn" onClick={() => edit([...questions, ''])}>
                  Add second question
                </button>
              ) : (
                <button className="ws-btn" onClick={() => edit(questions.slice(0, 1))}>
                  Remove second question
                </button>
              )}
              <button
                className="ws-btn"
                disabled={busy || questions.some((q) => !q.trim()) || duplicate}
                onClick={() => void plan(false)}
              >
                Save for later
              </button>
              {questions.length === 2 && (
                <button
                  className="ws-btn primary"
                  disabled={busy || questions.some((q) => !q.trim()) || duplicate}
                  onClick={() => void plan(true)}
                >
                  Review both tasks
                </button>
              )}
            </div>
          </>
        )}
        {kind === 'cite' && (
          <>
            {suggestion && (
              <div className="ws-quote">
                <RichText>{suggestion.text}</RichText>
              </div>
            )}
            <label className="ws-field">
              Reference
              <select value={reference} onChange={(e) => select(e.target.value)}>
                <option value="">Match or add a reference</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} · {s.url || s.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            {!reference && (
              <label className="ws-field">
                DOI or URL
                <input value={url} data-focus onChange={(e) => setUrl(e.target.value)} />
              </label>
            )}
            {match && (
              <p>
                Reuse {match.title} · {match.url || match.id}
              </p>
            )}
            {!reference && !(match && sourceUrl(url)) && (
              <>
                <label className="ws-field">
                  Source title
                  <input value={title} onChange={(e) => rename(e.target.value)} />
                </label>
                <label className="ws-field">
                  Citation text
                  <textarea rows={3} value={text} onChange={(e) => set(e.target.value)} />
                </label>
              </>
            )}
            <label className="ws-field">
              Page or other locator
              <input value={locator} onChange={(e) => locate(e.target.value)} />
            </label>
            {!!url && !reference && !sourceUrl(url) && <p role="alert">Check the DOI or URL.</p>}
            <p>No lookup. A citation does not confirm evidence or add the source to a request.</p>
            <button
              className="ws-btn primary"
              disabled={busy || (!match && (!title.trim() || (!!url && !sourceUrl(url))))}
              onClick={cite}
            >
              Confirm citation
            </button>
          </>
        )}
        {kind === 'object' && (
          <>
            <strong>From the conversation</strong>
            <div className="ws-quote">
              <RichText>{c.quote}</RichText>
            </div>
            <label className="ws-field">
              Finding
              <select value={finding} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose the finding to challenge</option>
                {results.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} · {r.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            {result && (
              <>
                <small>Revision · {result.updated}</small>
                <div className="ws-quote">
                  <RichText>{result.summary}</RichText>
                </div>
              </>
            )}
            <label className="ws-field">
              Objection
              <textarea rows={4} data-focus value={text} onChange={(e) => set(e.target.value)} />
            </label>
            <label className="ws-field">
              Evidence
              <input value={evidence} onChange={(e) => note(e.target.value)} />
            </label>
            <label className="ws-field">
              Proposed correction
              <input value={correction} onChange={(e) => propose(e.target.value)} />
            </label>
            <button className="ws-btn primary" disabled={disabled || !result} onClick={object}>
              Record objection
            </button>
          </>
        )}
        {kind === 'external' && (
          <>
            <p>This creates a finding in review with an external origin. No model or source is verified.</p>
            <label className="ws-field">
              Finding title
              <input value={title} onChange={(e) => rename(e.target.value)} />
            </label>
            <label className="ws-field">
              Finding text
              <textarea rows={6} value={text} onChange={(e) => set(e.target.value)} />
            </label>
            <button className="ws-btn primary" disabled={disabled || !title.trim()} onClick={external}>
              Save external finding
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

function SectionPicker({
  doc,
  sections,
  value,
  select,
}: {
  doc: Project
  sections: Item[]
  value: string
  select: (id: string) => void
}) {
  return (
    <label className="ws-field">
      Destination
      <select value={value} onChange={(e) => select(e.target.value)}>
        {sections.map((i) => (
          <option key={i.id} value={i.id}>
            {i.id === root(doc).id ? 'Project root · ' : ''}
            {i.title}
          </option>
        ))}
      </select>
    </label>
  )
}
