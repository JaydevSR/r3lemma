import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal } from '../Dialogs'
import { CopyTable } from './CopyTable'
import { mathSegments, mathRange, type Segment } from './math'
import { passageAt, selectRange, type Passage } from './quote'

type Renderer = (typeof import('katex'))['render']
const mathNamespace = 'http://www.w3.org/1998/Math/MathML'

function Formula({
  part,
  text,
  render,
  source,
}: {
  part: Segment
  text: string
  render: Renderer
  source: () => void
}) {
  const node = useRef<HTMLSpanElement>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    try {
      const wrapper = document.createElement('span')
      render(part.formula!, wrapper, {
        output: 'mathml',
        displayMode: !!part.display,
        strict: 'error',
        throwOnError: true,
        trust: false,
        maxExpand: 100,
        maxSize: 12,
      })
      const math = wrapper.querySelector('math')
      if (
        !math ||
        [math, ...math.querySelectorAll('*')].some(
          (n) => n.namespaceURI !== mathNamespace || [...n.attributes].some((a) => /^on|href|src/i.test(a.name)),
        )
      )
        throw Error()
      node.current?.replaceChildren(math)
    } catch {
      fail(true)
    }
  }, [part, render])
  const bounds = { 'data-start': part.start, 'data-end': part.end }
  if (failed) return <span {...bounds}>{text}</span>
  return (
    <button
      type="button"
      className="math-formula"
      data-formula={part.display ? 'display' : 'inline'}
      {...bounds}
      title={text}
      aria-label={'Show source for ' + text}
      onClick={source}
    >
      <span ref={node} />
    </button>
  )
}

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
  const parts = useMemo(() => mathSegments(answer), [answer])
  const [render, setRenderer] = useState<Renderer>()
  const [failed, fail] = useState(false)
  const [rendered, setView] = useState(true)
  const content = useRef<HTMLDivElement>(null)
  const [message, tell] = useState('')
  const [selected, select] = useState<Passage>()
  const renderedView = !!render && rendered
  useEffect(() => {
    if (!CSS.supports('math-style', 'normal') || !parts.some((p) => p.formula)) {
      fail(true)
      return
    }
    let live = true
    import('katex').then(
      (k) => {
        if (live) setRenderer(() => k.render)
      },
      () => {
        if (live) fail(true)
      },
    )
    return () => {
      live = false
    }
  }, [parts])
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
    const range = content.current ? mathRange(content.current, answer) : undefined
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
            disabled={!render}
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
          {failed
            ? 'No supported expressions or local math renderer available. The original source is shown.'
            : !render
              ? 'Loading the local math renderer…'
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
          {renderedView && render ? (
            parts.map((part) => {
              const text = answer.slice(part.start, part.end)
              return part.formula ? (
                <Formula
                  key={part.start}
                  part={part}
                  text={text}
                  render={render}
                  source={() => showSource(passageAt(answer, run, part.start, part.end))}
                />
              ) : (
                <span key={part.start} data-start={part.start} data-end={part.end}>
                  {text}
                </span>
              )
            })
          ) : (
            <span data-start={0} data-end={answer.length}>
              {answer}
            </span>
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
