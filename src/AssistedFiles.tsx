import { SourceChooser } from './ProjectSources'
import type { Excerpt, FileChoice, Outline } from './platform/desktop'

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
  return (
    <section aria-label="File excerpts" className="dialog-stack project-sources">
      <SourceChooser disabled={disabled} pick={pick} />
      {!!files.length && (
        <p>
          New file excerpts start local. Choose separately what to keep as notes and what to send for this
          outline. Folder listings stay here.
        </p>
      )}
      {files.map((file) => {
        const { source, keep, include } = file
        const { title, excerpt } = source
        const patch = (part: Partial<FileChoice>) =>
          change(files.map((f) => (f === file ? { ...f, ...part } : f)))
        return (
          <div key={excerpt.id} className="brief-excerpt dialog-stack">
            <label className="ws-field">
              Note name
              <input
                value={title}
                maxLength={200}
                onChange={(e) => patch({ source: { ...source, title: e.target.value } })}
              />
            </label>
            <small>
              {excerpt.title} · {excerpt.locator}
            </small>
            <textarea
              readOnly
              aria-label={'Selected text from ' + excerpt.title}
              value={excerpt.text}
              rows={3}
            />
            <div className="ws-row">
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
                className="ins-text"
                aria-label={'Remove ' + title}
                onClick={() => change(files.filter((other) => other !== file))}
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

export function FileSummary({ files, outline }: { files: FileChoice[]; outline?: Outline }) {
  return files.length ? (
    <section className="dialog-stack brief-omitted" aria-label="Reviewed file choices">
      <strong>{outline ? 'Files for this version' : 'File choices for this request'}</strong>
      {files.map((file) => {
        const {
          source: { excerpt, title },
          keep,
          include,
        } = file
        const linked = outline?.sections.filter((s) => s.sourceIds.includes(excerpt.id))
        return (
          <details key={excerpt.id}>
            <summary>
              {title} · {include ? (outline ? 'Sent' : 'Send') : 'Omitted from request'} ·{' '}
              {keep ? 'Keep as note' : 'No file note'}
            </summary>
            <small>
              {excerpt.title} · {excerpt.locator}
            </small>
            {keep && linked && (
              <p>
                {linked.length
                  ? 'Linked to ' + linked.map((s) => s.title).join(', ')
                  : 'Will link to the root question.'}
              </p>
            )}
            <div className="ws-quote">{excerpt.text}</div>
          </details>
        )
      })}
      {outline && (
        <small>
          Kept notes and source locators appear in project exports. Review the proposed text for claims or
          quotations from material you chose to send only.
        </small>
      )}
    </section>
  ) : null
}

export function unsavedLinks(files: FileChoice[], outline: Outline) {
  const excluded = new Set(files.filter((f) => !f.keep).map((f) => f.source.excerpt.id))
  return outline.sections.flatMap((section) => section.sourceIds.filter((id) => excluded.has(id)))
}
