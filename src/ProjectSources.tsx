import { useLayoutEffect, useRef } from 'react'
import { usePaneFocus } from './usePaneFocus'
import { FolderInput } from 'lucide-react'
import { desktop, type ProjectSource } from './platform/desktop'
import type { Picked } from './conversation/BringWork'
import { useFileTarget } from './desktop/fileDrop'

export async function inspectFolder(paths?: string[]) {
  if (paths?.length) return desktop.listTexts(paths)
  const folder = await desktop.chooseResearch()
  return folder ? desktop.listTexts([folder]) : undefined
}

// Keep a short title for one file. Use the relative locator to distinguish two
// matches without persisting an absolute path or changing the recorded text.
export function projectNotes(picked: Picked[], previous: ProjectSource[]) {
  const names = new Set(previous.map((s) => s.title))
  return picked.map(({ excerpt, binding }) => {
    const leaf = excerpt.title.split('/').at(-1) ?? excerpt.title
    const base = (
      names.has(leaf) || picked.some((p) => p.excerpt !== excerpt && p.excerpt.title.split('/').at(-1) === leaf)
        ? excerpt.title
        : leaf
    ).slice(-200)
    let title = base
    for (let i = 2; names.has(title); i++) {
      const suffix = ' · ' + i
      title = base.slice(0, 200 - suffix.length) + suffix
    }
    names.add(title)
    return { excerpt, binding, title }
  })
}

export function SourceChooser({ pick, disabled }: { pick: (paths?: string[]) => void; disabled: boolean }) {
  const chooser = useRef<HTMLButtonElement>(null)
  const browsing = useRef(false)
  useLayoutEffect(() => {
    if (!disabled && browsing.current) {
      browsing.current = false
      chooser.current?.focus()
    }
  }, [disabled])
  const { attachments } = useFileTarget('project-sources', disabled ? undefined : 'attachments', pick)
  return (
    <div ref={attachments} className="source-chooser ws-row">
      <button
        className="ws-btn"
        disabled={disabled}
        ref={chooser}
        type="button"
        onClick={() => {
          browsing.current = true
          pick()
        }}
      >
        <FolderInput aria-hidden /> Choose source folder
      </button>
      <small>Or drop files or a folder to inspect. Only excerpts you choose become notes.</small>
    </div>
  )
}

// Stay in the same list. Moving to a surviving name also keeps a held
// Enter key from removing a second source.
export function useFileNoteFocus() {
  const section = useRef<HTMLElement>(null)
  const focusPane = usePaneFocus()
  function afterRemoval(index: number) {
    focusPane(() => {
      const names = section.current?.querySelectorAll<HTMLInputElement>('[data-file-note]')
      const target =
        names?.[index] ??
        names?.[index - 1] ??
        section.current?.querySelector<HTMLButtonElement>('.source-chooser button')
      target?.focus()
    })
  }
  return { section, afterRemoval }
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
  const { section, afterRemoval } = useFileNoteFocus()
  return (
    <section ref={section} className="dialog-stack project-sources" aria-label="Project excerpts">
      <h3>
        Source notes <span>{sources.length ? '· ' + sources.length : '· Optional'}</span>
      </h3>
      <SourceChooser disabled={disabled} pick={pick} />
      {!!sources.length && (
        <p>
          Notes link to the root question. Exports include their text and locators, excluding folder contents,
          absolute paths and file permissions. No models will run.
        </p>
      )}
      {sources.map((s, i) => (
        <div className="note-entry" key={s.excerpt.id}>
          <label className="ws-field">
            Note name
            <input
              data-file-note
              required
              maxLength={200}
              value={s.title}
              onChange={(e) => change(sources.map((t) => (t === s ? { ...s, title: e.target.value } : t)))}
            />
          </label>
          <small>
            Note {i + 1} · <bdi dir="ltr">{s.excerpt.title}</bdi> · {s.excerpt.locator}
          </small>
          <textarea
            className="ws-quote"
            rows={3}
            readOnly
            aria-label={'Note text ' + (i + 1)}
            value={s.excerpt.text}
          />
          <div>
            <button
              type="button"
              className="ws-btn quiet compact danger"
              aria-description={'Note ' + (i + 1) + ' · ' + (s.title || s.excerpt.title)}
              onClick={() => {
                change(sources.filter((t) => t !== s))
                afterRemoval(i)
              }}
            >
              Remove excerpt
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}
