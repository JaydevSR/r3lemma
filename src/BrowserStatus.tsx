import { useEffect, useRef, useState } from 'react'
import { CircleAlert, X } from 'lucide-react'

export function Notification({
  message,
  dismiss,
  inline = false,
}: {
  message: string
  dismiss: () => void
  inline?: boolean
}) {
  const [announcement, announce] = useState('')
  useEffect(() => announce(message), [message])
  const [paused, pause] = useState(false)
  const [focused, hold] = useState(false)
  const origin = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (paused || focused) return
    const id = window.setTimeout(dismiss, 6000)
    return () => clearTimeout(id)
  }, [message, paused, focused, dismiss])
  return (
    <div
      className={inline ? 'ins-message' : 'browser-notice ws-reveal'}
      onPointerEnter={() => pause(true)}
      onPointerLeave={() => pause(false)}
    >
      <span role="status" aria-atomic="true">
        {announcement}
      </span>
      <button
        className="ws-icon"
        aria-label="Dismiss notification"
        onFocus={(event) => {
          origin.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null
          hold(true)
        }}
        onBlur={() => hold(false)}
        onClick={() => {
          dismiss()
          const previous = origin.current
          requestAnimationFrame(() => {
            if (previous?.isConnected && !previous.closest('[inert]') && previous.getClientRects().length)
              previous.focus({ preventScroll: true })
            if (document.activeElement === document.body) {
              const fallback =
                document.querySelector<HTMLElement>(
                  '.ins-modal [aria-label="Close node"],.sidebar[role=dialog] .project[aria-current]',
                ) ??
                document.querySelector<HTMLElement>('.tree-map,.kg-viewport,.kg-library .kg-search input') ??
                document.querySelector<HTMLElement>('.views [aria-current]')
              fallback?.focus({ preventScroll: true })
            }
          })
        }}
      >
        <X aria-hidden />
      </button>
    </div>
  )
}

type Failure = {
  error: string
  conflict: boolean
  saving: boolean
  retry: () => void
  download: () => void
  reload: () => void
  inline?: boolean
}
export function SaveProblem({ error, conflict, saving, retry, download, reload, inline = false }: Failure) {
  return (
    <div role="alert" className={'browser-error ' + (inline ? 'ins-failure' : 'save-error')}>
      <CircleAlert aria-hidden />
      <div>
        <strong>{error}</strong>
        <span>
          Your edits are still in this window.{' '}
          {conflict ? 'Reloading replaces all local edits.' : 'Export a copy or try saving again.'}
        </span>
      </div>
      <div className="browser-actions">
        <button className="ws-btn" onClick={download}>
          Export
        </button>
        {conflict ? (
          <button className="ws-btn" disabled={saving} onClick={reload}>
            Reload latest
          </button>
        ) : (
          <button className="ws-btn" disabled={saving} onClick={retry}>
            {inline ? 'Retry save' : 'Retry'}
          </button>
        )}
      </div>
    </div>
  )
}
