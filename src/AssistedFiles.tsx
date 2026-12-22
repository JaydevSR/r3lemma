import { RichText } from './RichText'
import { SourceChooser, useFileNoteFocus } from './ProjectSources'
import type { Excerpt, FileChoice, Outline } from './platform/desktop'

export type TextChoice = Excerpt & { included: boolean; keep: boolean }

export function typedMaterial({ id, title, text, kind }: TextChoice): Excerpt {
  return { id, title, text, kind }
}

export function complete(excerpt: Excerpt) {
  return !!excerpt.title.trim() && !!excerpt.text.trim()
}

export function projectMaterial({ source: { title, excerpt } }: FileChoice): Excerpt {
  return {
    id: excerpt.id,
    title: title.trim(),
    text: excerpt.text,
    kind: 'Note',
    locator: excerpt.title + ' · ' + excerpt.locator,
  }
}

export function BriefFiles({
  files,
  change,
  pick,
  disabled,
}: {
  files: FileChoice[]
  change: (files: FileChoice[]) => void
  pick: (paths?: string[]) => void
  disabled: boolean
}) {
  const { section, afterRemoval } = useFileNoteFocus()
  return (
    <section ref={section} aria-label="File excerpts" className="dialog-stack project-sources">
      <h3>
        Files <span>· {files.length ? files.length + ' selected' : 'Optional'}</span>
      </h3>
      <SourceChooser disabled={disabled} pick={pick} />
      {!!files.length && (
        <p>
          New file excerpts start local. Choose separately what to keep as notes and what to send for this outline.
          Folder listings stay here.
        </p>
      )}
      {files.map((file, index) => {
        const { source, keep, include } = file
        const { title, excerpt } = source
        const patch = (part: Partial<FileChoice>) => change(files.map((f) => (f === file ? { ...f, ...part } : f)))
        return (
          <div key={excerpt.id} className="brief-excerpt dialog-stack">
            <label className="ws-field">
              Note name
              <input
                data-file-note
                value={title}
                maxLength={200}
                onChange={(e) => patch({ source: { ...source, title: e.target.value } })}
              />
            </label>
            <small>
              {excerpt.title} · {excerpt.locator}
            </small>
            <textarea readOnly aria-label={'Selected text from ' + excerpt.title} value={excerpt.text} rows={3} />
            <div className="ws-row brief-permission">
              <label className="ws-choice">
                <input
                  type="checkbox"
                  checked={keep}
                  aria-label={'Keep ' + title + ' in project'}
                  onChange={(e) => patch({ keep: e.target.checked })}
                />
                Keep in project
              </label>
              <label className="ws-choice">
                <input
                  type="checkbox"
                  checked={include}
                  aria-label={'Send ' + title + ' for outline'}
                  onChange={(e) => patch({ include: e.target.checked })}
                />
                Send for this outline
              </label>
              <button
                type="button"
                className="ws-btn danger compact quiet"
                aria-label={'Remove ' + title}
                onClick={() => {
                  change(files.filter((other) => other !== file))
                  afterRemoval(index)
                }}
              >
                Remove
              </button>
            </div>
            {include && !keep && (
              <small>
                Text may be quoted or summarized in the generated draft. Check the proposal before approval.
              </small>
            )}
          </div>
        )
      })}
    </section>
  )
}

export function FileSummary({
  files,
  notes,
  outline,
}: {
  files: FileChoice[]
  notes: TextChoice[]
  outline?: Outline
}) {
  const sources = [
    ...notes.map((n) => ({
      excerpt: typedMaterial(n),
      title: n.title || 'Untitled excerpt',
      keep: n.keep && complete(n),
      include: n.included && complete(n),
      detail: complete(n) ? n.kind : 'Missing title or text',
    })),
    ...files.map(({ source: { excerpt, title }, keep, include }) => ({
      excerpt,
      title,
      keep,
      include,
      detail: excerpt.title + ' · ' + excerpt.locator,
    })),
  ]
  return sources.length ? (
    <section className="dialog-stack brief-omitted" aria-label="Reviewed source choices">
      <strong>{outline ? 'Sources for this version' : 'Source choices for this request'}</strong>
      {sources.map(({ excerpt, title, include, keep, detail }) => {
        const linked = outline?.sections.filter((s) => s.sourceIds.includes(excerpt.id))
        return (
          <details key={excerpt.id}>
            <summary>
              {title} · {include ? (outline ? 'Sent' : 'Send') : 'Omitted from request'} ·{' '}
              {keep
                ? 'kind' in excerpt && excerpt.kind === 'Reference'
                  ? 'Keep as reference'
                  : 'Keep as note'
                : 'Omitted from project'}
            </summary>
            <small>{detail}</small>
            {keep && linked && (
              <p>
                {linked.length
                  ? 'Linked to ' + linked.map((s) => s.title).join(', ')
                  : 'Will link to the root question.'}
              </p>
            )}
            <div tabIndex={0} className="ws-quote">
              <RichText>{excerpt.text}</RichText>
            </div>
          </details>
        )
      })}
      {outline && (
        <small>
          Kept sources and their locators appear in project exports. Review the proposed text for claims or
          quotations from material you chose to send only.
        </small>
      )}
    </section>
  ) : null
}

export function unsavedLinks(files: FileChoice[], notes: TextChoice[], outline: Outline) {
  const excluded = new Set([
    ...files.filter((f) => !f.keep).map((f) => f.source.excerpt.id),
    ...notes.filter((n) => !n.keep).map((n) => n.id),
  ])
  return outline.sections.flatMap((section) => section.sourceIds.filter((id) => excluded.has(id)))
}
