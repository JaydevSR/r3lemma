import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { composingText } from './desktop/menus'
import { FolderOpen } from 'lucide-react'
import './project-files.css'

type Props = {
  label: string
  value: string
  change: (value: string) => void
  pick: () => Promise<string | null>
  run: (action: () => Promise<void>) => Promise<void>
  busy: boolean
  optional?: boolean
  focus?: boolean
  hint?: ReactNode
}

export function PathField({ label, value, change, pick, run, busy, optional, focus, hint }: Props) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const browse = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<'browse' | 'field' | undefined>(undefined)

  useLayoutEffect(() => {
    if (busy || !returnTo.current) return
    const target = returnTo.current === 'browse' ? browse.current : input.current
    returnTo.current = undefined
    target?.focus()
  }, [busy])

  const choose = () =>
    run(async () => {
      returnTo.current = 'browse'
      const path = await pick()
      if (path) {
        change(path)
        returnTo.current = 'field'
      }
    })

  return (
    <div className="ws-field path-field">
      <label htmlFor={id}>{label}</label>
      <div className="path-row">
        <textarea
          rows={1}
          id={id}
          ref={input}
          dir="ltr"
          data-focus={focus || undefined}
          aria-describedby={hint ? id + '-hint' : undefined}
          required={!optional}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || composingText(e.nativeEvent)) return
            e.preventDefault()
            if (!e.repeat && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey)
              e.currentTarget.form?.requestSubmit()
          }}
          onChange={(e) => change(e.target.value.replace(/[\r\n]/g, ''))}
        />
        <button type="button" ref={browse} className="ws-btn" aria-label={'Browse for ' + label} onClick={choose}>
          <FolderOpen aria-hidden /> Browse
        </button>
      </div>
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  )
}
