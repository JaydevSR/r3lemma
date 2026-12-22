import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Modal } from '../Dialogs'

type Confirmation = {
  title: string
  detail: string
  action: string
  accept: () => void
}

export const writing = () => !!document.querySelector('[data-busy="true"]')
export const unsaved = () => !!document.querySelector('[data-unsaved="true"],[data-unsubmitted="true"]')

// All desktop discard paths share a single prompt. Block the native close
// immediately, even when another close request arrives before React paints.
export function useDismissal(installing: { current: boolean }) {
  const [prompt, display] = useState<Confirmation | 'busy'>()
  const pending = useRef(false)
  function request(next: Confirmation | 'busy') {
    if (pending.current) return
    pending.current = true
    display(next)
  }
  function dismiss() {
    pending.current = false
    display(undefined)
  }
  useEffect(() => {
    const win = getCurrentWindow()
    const off = win.onCloseRequested((event) => {
      if (installing.current || document.body.classList.contains('presenting')) {
        event.preventDefault()
        return
      }
      if (!pending.current && !writing() && !unsaved()) return
      event.preventDefault()
      if (writing()) request('busy')
      else
        request({
          title: 'Close r3lemma?',
          detail:
            'Closing will discard unsaved edits and unsent drafts in all projects in this window. Saved work will be kept.',
          action: 'Discard and close',
          accept: () => {
            if (writing()) request('busy')
            else void win.destroy()
          },
        })
    })
    return () => {
      void off.then((unlisten) => unlisten())
    }
  }, [installing])

  const dialog =
    prompt === 'busy' ? (
      <PendingWrite close={dismiss} />
    ) : prompt ? (
      <Modal title={prompt.title} close={dismiss}>
        <div className="dialog-stack">
          <p>{prompt.detail}</p>
          <div className="ws-actions">
            <button
              className="ws-btn danger"
              onClick={() => {
                dismiss()
                prompt.accept()
              }}
            >
              {prompt.action}
            </button>
            <button className="ws-btn primary" data-focus onClick={dismiss}>
              Keep editing
            </button>
          </div>
        </div>
      </Modal>
    ) : null
  return { request, dialog }
}

function PendingWrite({ close }: { close: () => void }) {
  const [busy, setBusy] = useState(writing)
  useEffect(() => {
    const observer = new MutationObserver(() => setBusy(writing()))
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-busy'],
    })
    setBusy(writing())
    return () => observer.disconnect()
  }, [])
  return (
    <Modal title="Closing the workspace" close={close}>
      <div className="dialog-stack">
        <p role="status">
          {busy
            ? 'Waiting for the current operation to finish before closing.'
            : unsaved()
              ? 'The operation finished. Check your unsaved changes before closing.'
              : 'The operation finished. You can close the workspace now.'}
        </p>
        <div className="ws-actions">
          <button data-focus className="ws-btn primary" onClick={close}>
            Return to workspace
          </button>
        </div>
      </div>
    </Modal>
  )
}
