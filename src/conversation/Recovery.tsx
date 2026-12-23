import { useEffect, useState } from 'react'
import { deviceSetting } from '../desktop/device'
import { uid } from '../model'
import { desktop, type Unsent } from '../platform/desktop'
import type { ConversationMemory } from './types'

const enabled = deviceSetting('recoverQuestions', false, (v) => v === true)
export const useRecoverySetting = enabled.useValue
const session = uid()
let timer: number | undefined
let pending = Promise.resolve()
let written = false

// Serialize writes so that a late keystroke cannot resurrect a cleared draft.
// Capture only question text, never an excerpt, file grant or previous approval.
function write(drafts: Unsent[]) {
  const operation = pending.then(() => desktop.saveRecovery(session, drafts))
  pending = operation.catch(() => {})
  return operation
}
export function updateRecovery(memory: ConversationMemory, report: (message: string) => void) {
  window.clearTimeout(timer)
  if (!enabled.current()) return
  const save = () => {
    const drafts = memory.pending().flatMap(([key, draft]) => {
      if (!draft.question || draft.fork) return []
      const [projectId, threadId] = key.split('/')
      return [{ projectId, threadId, id: draft.id, question: draft.question }]
    })
    if (!drafts.length && !written) return
    written = true
    const operation = write(drafts)
    const queued = pending
    operation.then(() => {
      if (pending === queued && !drafts.length) written = false
    }, () => report('Could not update question recovery. Keep a separate copy before closing.'))
  }
  if (memory.dirty) timer = window.setTimeout(save, 250)
  else save()
}

export function clearWindowRecovery() {
  window.clearTimeout(timer)
  if (!written) return
  return write([]).then(() => { written = false })
}

export function RecoverySetting() {
  const on = enabled.useValue()
  const [message, report] = useState('')
  const [confirm, ask] = useState(false)
  async function change(checked: boolean) {
    const error = enabled.save(checked)
    report(error)
    if (!error && !checked) {
      try {
        await clearWindowRecovery()
        await desktop.forgetRecovery()
        ask(false)
      } catch {
        report('Could not clear recovery copies. Try again before leaving this computer.')
      }
    }
  }
  return (
    <>
      <label className="ws-choice">
        <input type="checkbox" checked={on} onChange={(e) => e.target.checked ? void change(true) : ask(true)} />
        Recover unsent questions after a crash
      </label>
      <small>
        Saves question text in the unencrypted registry on this computer as you type. Excludes attachments,
        parked drafts and unsent branches. Return to the same discussion to recover text. Nothing is sent.
      </small>
      {confirm && (
        <div className="ws-actions">
          <button className="ws-btn" onClick={() => ask(false)}>Cancel</button>
          <button className="ws-btn danger" onClick={() => void change(false)}>Turn off and clear all recovery copies</button>
        </div>
      )}
      {message && <small role="alert">{message}</small>}
    </>
  )
}

export function Recovery({ projectId, threadId, occupied, restore }: {
  projectId: string
  threadId: string
  occupied: boolean
  restore: (question: string) => void
}) {
  const [copies, set] = useState<Unsent[]>([])
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  useEffect(() => {
    let live = true
    desktop.recoverQuestions(session, { projectId, threadId }).then(
      (rows) => { if (live) set(rows) },
      () => { if (live) warn('Could not check for recovered questions.') },
    )
    return () => { live = false }
  }, [projectId, threadId])
  const copy = copies[0]
  if (!copy) return error ? <small role="alert">{error}</small> : null
  async function forget() {
    lock(true)
    try {
      await desktop.forgetRecovery(copy.id)
      set(copies.slice(1))
      warn('')
    } catch {
      warn('Could not discard the recovery copy.')
    } finally {
      lock(false)
    }
  }
  return (
    <details className="conversation-note">
      <summary>Recover unsent question ({copies.length})</summary>
      <p style={{ maxHeight: '6em', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{copy.question}</p>
      <small>Text only. Check sources and destination before sending. {occupied && 'Park your current draft first.'}</small>
      <div className="ws-actions">
        <button type="button" className="ws-btn" disabled={busy || occupied}
          onClick={() => { restore(copy.question); void forget() }}>Restore question</button>
        <button type="button" className="ws-btn" disabled={busy} onClick={() => void forget()}>Discard recovery copy</button>
      </div>
      {error && <small role="alert">{error}</small>}
    </details>
  )
}
