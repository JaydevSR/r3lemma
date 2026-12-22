import { useMemo, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { CopyTable } from './CopyTable'
import { mathSegments } from './math'
import { RichText } from '../RichText'
import { sourceRange } from '../sourceRange'
import { passageAt, selectRange, type Passage } from './quote'

export function MathReader({
  answer,
  run,
  close,
  choose,
}: {
  answer: string
  run: string | null
  close: () => void
  choose: (selection: Passage) => void
}) {
  const available = useMemo(
    () => CSS.supports('math-style', 'normal') && mathSegments(answer).some((p) => p.formula),
    [answer],
  )
  const [rendered, setView] = useState(true)
  const content = useRef<HTMLDivElement>(null)
  const [message, tell] = useState('')
  const [selected, select] = useState<Passage>()
  const renderedView = available && rendered
  function showSource(selection?: Passage, issue = '') {
    tell(issue)
    select(selection)
    setView(false)
    if (selection)
      requestAnimationFrame(() => {
        if (content.current) selectRange(content.current, selection.anchor.start, selection.quote)
      })
  }
  function selectedSource() {
    const range = content.current ? sourceRange(content.current, true) : undefined
    return range && passageAt(answer, run, range.start, range.end)
  }
  function read() {
    const next = selectedSource()
    select(next)
    if (!next && !window.getSelection()?.isCollapsed)
      tell('This selection crosses part of a formula. Select the passage in Source.')
    else tell('')
  }
  return (
    <Modal title="Read math" close={close}>
      <div className="dialog-stack math-view">
        <div className="ws-row" role="group" aria-label="Equation display">
          <button className="ws-btn" aria-pressed={!renderedView} onClick={() => showSource(selected)}>
            Source
          </button>
          <button
            className="ws-btn"
            aria-pressed={renderedView}
            disabled={!available}
            onClick={() => {
              select(undefined)
              tell('')
              setView(true)
            }}
          >
            Rendered
          </button>
        </div>
        <small>
          {!available
            ? 'No supported expressions or local math renderer available. The original source is shown.'
            : renderedView
              ? 'Activate a formula to select its source. Unrecognized expressions stay in TeX.'
              : 'Select the exact text to use in the answer.'}
        </small>
        <div
          className="math-reading"
          role="region"
          aria-label={renderedView ? 'Rendered answer' : 'Original TeX source'}
          key={String(renderedView)}
          tabIndex={0}
          ref={content}
          onMouseUp={read}
          onKeyUp={read}
          onTouchEnd={read}
          onCopy={(e) => {
            if (!renderedView) return
            e.preventDefault()
            const passage = selectedSource()
            if (passage) e.clipboardData.setData('text/plain', passage.quote)
            else showSource(undefined, 'No text copied. Select the exact TeX in Source before copying.')
          }}
        >
          {renderedView ? (
            <RichText onFormula={(start, end) => showSource(passageAt(answer, run, start, end))}>{answer}</RichText>
          ) : (
            answer
          )}
        </div>
        {message && <p role="status">{message}</p>}
        <div className="ws-actions">
          <CopyTable answer={answer} />
          <button className="ws-btn" onClick={close}>
            Back to answer
          </button>
          <button className="ws-btn primary" disabled={!selected} onClick={() => selected && choose(selected)}>
            Select in answer
          </button>
        </div>
      </div>
    </Modal>
  )
}
