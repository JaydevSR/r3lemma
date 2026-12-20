import { desktop, type ProjectSource } from './platform/desktop'
import type { Picked } from './conversation/BringWork'
import { useFileTarget } from './desktop/fileDrop'

export async function inspectFolder(paths?: string[]) {
  if (paths?.length) return desktop.listTexts(paths)
  const folder = await desktop.chooseResearch()
  return folder ? desktop.listTexts([folder]) : undefined
}

export function asSource({ excerpt, binding }: Picked): ProjectSource {
  return { excerpt, binding, title: (excerpt.title.split('/').at(-1) ?? excerpt.title).slice(0, 200) }
}

export function SourceChooser({ pick, disabled }: { pick: (paths?: string[]) => void; disabled: boolean }) {
  const { attachments } = useFileTarget('project-sources', disabled ? undefined : 'attachments', pick)
  return (
    <div ref={attachments} className="source-chooser ws-row">
      <button className="ws-btn" type="button" onClick={() => pick()}>
        Choose source folder
      </button>
      <small>or drop files or a folder here to inspect</small>
    </div>
  )
}

export function ProjectSources({
  sources,
  change,
  pick,
  disabled,
}: {
  sources: ProjectSource[]
  change: (sources: ProjectSource[]) => void
  pick: (paths?: string[]) => void
  disabled: boolean
}) {
  return (
    <section className="dialog-stack project-sources" aria-label="Project excerpts">
      <SourceChooser disabled={disabled} pick={pick} />
      {!!sources.length && (
        <p>
          The project will contain these notes linked to the root question. JSON exports include the notes and
          source locators. The rest of the folder, absolute file paths and file permissions stay out. No
          models will run.
        </p>
      )}
      {sources.map((s, i) => (
        <div className="dialog-stack" key={s.excerpt.id}>
          <label className="ws-field">
            Note name
            <input
              required
              maxLength={200}
              value={s.title}
              onChange={(e) => change(sources.map((t) => (t === s ? { ...s, title: e.target.value } : t)))}
            />
          </label>
          <small>
            Uses · {s.excerpt.title} · {s.excerpt.locator}
          </small>
          <textarea
            className="ws-quote"
            rows={3}
            readOnly
            aria-label={'Note text ' + (i + 1)}
            value={s.excerpt.text}
          />
          <div>
            <button type="button" className="ws-btn" onClick={() => change(sources.filter((t) => t !== s))}>
              Remove excerpt
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}
