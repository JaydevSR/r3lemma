import { RichText } from '../RichText'
import { useState } from 'react'
import { Modal } from '../Dialogs'
import { deviceSetting } from '../desktop/device'
import { composingText, modalOpen } from '../desktop/menus'
import type { Draft, Turn } from './types'

const arrowRecall = deviceSetting('arrow-recall', false, (v) => v === true)

export function useRecall(draft: Draft, turns: Turn[], enabled: boolean, change: (question: string) => void) {
  const arrow = arrowRecall.useValue()
  const [picked, show] = useState<Turn>()
  const [current, recall] = useState<string>()
  const active = turns.findIndex((t) => t.id === current && t.question === draft.question)
  const leave = () => recall(undefined)
  function handle(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const field = e.currentTarget
    if (
      !arrow ||
      !enabled ||
      !turns.length ||
      e.defaultPrevented ||
      modalOpen() ||
      composingText(e.nativeEvent) ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey ||
      field.selectionStart !== field.selectionEnd ||
      draft.excerpts.length ||
      draft.projectSources?.length ||
      draft.files?.length
    )
      return false
    const down = e.key === 'ArrowDown'
    const escape = e.key === 'Escape'
    if (active < 0 && (draft.question || e.key !== 'ArrowUp')) return false
    if (!down && !escape && e.key !== 'ArrowUp') return false
    e.preventDefault()
    e.stopPropagation()
    if (e.repeat) return true
    const next = escape ? undefined : turns[active < 0 ? turns.length - 1 : Math.max(0, active + (down ? 1 : -1))]
    recall(next?.id)
    change(next?.question ?? '')
    const value = next?.question ?? ''
    requestAnimationFrame(() => {
      if (field.dataset.draft === draft.id && field.value === value)
        field.setSelectionRange(value.length, value.length)
    })
    return true
  }
  const dialog = picked && (
    <RecallDialog
      position={turns.indexOf(picked) + 1}
      turn={picked}
      draft={draft}
      close={() => show(undefined)}
      use={(question) => {
        show(undefined)
        leave()
        change(question)
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.question-input')?.focus())
      }}
    />
  )
  return { dialog, handle, show, leave, active: active >= 0 }
}

function RecallDialog({
  position,
  turn,
  draft,
  close,
  use: insert,
}: {
  turn: Turn
  position: number
  draft: Draft
  close: () => void
  use: (question: string) => void
}) {
  const enabled = arrowRecall.useValue()
  const [problem, warn] = useState('')
  return (
    <Modal title="Recall question" close={close}>
      <div className="dialog-stack recall-dialog">
        <strong>Question {position} · This discussion</strong>
        <div className="ws-quote" tabIndex={0}>
          <RichText>{turn.question}</RichText>
        </div>
        <p>Copy just the question. Your current model and context choices stay in place.</p>
        {draft.question && (
          <details open>
            <summary>Current text will be replaced</summary>
            <div className="ws-quote" tabIndex={0}>
              {draft.question}
            </div>
          </details>
        )}
        <label className="ws-choice">
          <input type="checkbox" checked={enabled} onChange={(e) => warn(arrowRecall.save(e.target.checked))} />
          Use Up and Down to recall from an empty question
        </label>
        {problem && <p role="alert">{problem}</p>}
        <div className="ws-actions">
          <button data-focus className="ws-btn" onClick={close}>
            Cancel
          </button>
          <button className="ws-btn primary" onClick={() => insert(turn.question)}>
            {draft.question ? 'Replace question text' : 'Use question'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
