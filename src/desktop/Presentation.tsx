import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { wrapDialogTab } from '../Dialogs'
import './presentation.css'

type Preview = { html: string; trigger: HTMLButtonElement }
const Context = createContext<(preview: Preview) => void>(() => {})
export const usePresentation = () => useContext(Context)

// Keep the presentation outside the project subtree. A background save can
// invalidate that preview but must never expose the workspace on a shared screen.
export function PresentationHost({ children }: { children: ReactNode }) {
  const [active, present] = useState<Preview>()
  return (
    <Context.Provider value={present}>
      {children}
      {active &&
        createPortal(<Presentation preview={active} exit={() => present(undefined)} />, document.body)}
    </Context.Provider>
  )
}

function Presentation({ preview, exit }: { preview: Preview; exit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  // The native renderer escapes all supplied content. Only copy its text nodes
  // into React, with no imported markup, style, URLs or document attributes.
  const [content] = useState(() => {
    const doc = new DOMParser().parseFromString(preview.html, 'text/html')
    const text = (tag: string) => doc.querySelector(tag)?.textContent
    return {
      header: text('header'),
      title: text('h1'),
      footer: text('footer'),
      sections: Array.from(doc.querySelectorAll('main section'), (s) => [
        s.querySelector('h2')?.textContent,
        s.querySelector('p')?.textContent,
      ]),
    }
  })
  useLayoutEffect(() => {
    const el = dialog.current!,
      root = document.getElementById('root')!
    el.showModal()
    root.inert = true
    root.setAttribute('aria-hidden', 'true')
    document.body.classList.add('presenting')
    window.getSelection()?.removeAllRanges()
    el.querySelector('button')?.focus()
    return () => {
      document.body.classList.remove('presenting')
      root.removeAttribute('aria-hidden')
      root.inert = false
      el.close()
      if (preview.trigger.isConnected) preview.trigger.focus({ preventScroll: true })
      else document.querySelector<HTMLElement>('.ins-modal')?.focus({ preventScroll: true })
    }
  }, [preview])
  return (
    <dialog
      ref={dialog}
      className="presentation"
      aria-label="Finding presentation"
      onCancel={(e) => {
        e.preventDefault()
        exit()
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          if (!e.repeat && !e.nativeEvent.isComposing) exit()
        } else wrapDialogTab(e)
      }}
    >
      <div>
        <button type="button" onClick={exit}>
          Exit presentation
        </button>
      </div>
      <article tabIndex={0} aria-label="Previewed finding">
        <header>{content.header}</header>
        <h1>{content.title}</h1>
        {content.sections.map(([heading, text], i) => (
          <section key={i}>
            <h2>{heading}</h2>
            <p>{text}</p>
          </section>
        ))}
        <footer>{content.footer}</footer>
      </article>
    </dialog>
  )
}
