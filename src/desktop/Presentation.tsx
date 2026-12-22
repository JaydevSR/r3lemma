import { RichText } from '../RichText'
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LogOut } from 'lucide-react'
import { wrapDialogTab } from '../Dialogs'
import type { Handoff } from '../handoff'
import { desktop } from '../platform/desktop'
import { composingText, setPresentationMenus } from './menus'
import './finding.css'
import './presentation.css'

type Preview = { html: string; record: Handoff; trigger: HTMLButtonElement; invalidate: () => void }
const Context = createContext<(preview: Preview) => void>(() => {})
export const usePresentation = () => useContext(Context)

// Keep the presentation outside the project subtree. A background save can
// invalidate that preview but must never expose the workspace on a shared screen.
export function PresentationHost({ children }: { children: ReactNode }) {
  const [active, present] = useState<Preview>()
  return (
    <Context.Provider value={present}>
      {children}
      {active && createPortal(<Presentation preview={active} exit={() => present(undefined)} />, document.body)}
    </Context.Provider>
  )
}

function Presentation({ preview, exit }: { preview: Preview; exit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [verified, verify] = useState<boolean>()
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
    const wasHidden = root.getAttribute('aria-hidden')
    const wasInert = root.inert
    let current = true
    el.showModal()
    root.inert = true
    root.setAttribute('aria-hidden', 'true')
    document.body.classList.add('presenting')
    setPresentationMenus()
    window.dispatchEvent(new Event('presentation-start'))
    window.getSelection()?.removeAllRanges()
    el.querySelector('button')?.focus()
    // The workspace is already covered. Recheck the approved bytes against the
    // saved revision, then freeze this view even if background work completes.
    function checked(valid: boolean) {
      if (!current) return
      verify(valid)
      if (!valid) preview.invalidate()
    }
    desktop.handoff(preview.record).then(
      (html) => checked(html === preview.html),
      () => checked(false),
    )
    return () => {
      current = false
      window.getSelection()?.removeAllRanges()
      el.close()
      if (wasHidden === null) root.removeAttribute('aria-hidden')
      else root.setAttribute('aria-hidden', wasHidden)
      root.inert = wasInert
      document.body.classList.remove('presenting')
      setPresentationMenus()
      const trigger = preview.trigger
      const fallback = [
        'dialog[open]:not(.presentation) [data-focus]:enabled',
        '.ins-modal .handoff-panel[open] [data-preview]:enabled',
        '.ins-modal .handoff-panel > summary',
        '.ins-modal',
        '.question-input:enabled',
        '.tree-map',
        '.kg-viewport',
      ]
        .map((selector) => document.querySelector<HTMLElement>(selector))
        .find((node) => node?.getClientRects().length && !node.closest('[inert]'))
      if (trigger.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length)
        trigger.focus({ preventScroll: true })
      if (document.activeElement !== trigger) {
        fallback?.focus({ preventScroll: true })
        fallback?.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [preview])
  return (
    <dialog
      ref={dialog}
      className="presentation"
      aria-label="Finding presentation"
      onCancel={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          if (!e.repeat && !composingText(e.nativeEvent) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey)
            exit()
        } else if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
        else wrapDialogTab(e)
      }}
    >
      <div>
        <button type="button" onClick={exit} title="Exit presentation (Esc)">
          <LogOut aria-hidden size={16} /> Exit presentation
        </button>
      </div>
      {verified === undefined ? (
        <p role="status">Checking this revision…</p>
      ) : !verified ? (
        <p role="alert">This preview is no longer available. Exit and review the finding again.</p>
      ) : (
        <article className="finding-record" tabIndex={0} aria-label="Previewed finding">
          <header>{content.header}</header>
          <h1>{content.title}</h1>
          {content.sections.map(([heading, text], i) => (
            <section key={i}>
              <h2>{heading}</h2>
              <RichText links={false} plain={<p>{text}</p>}>
                {text ?? ''}
              </RichText>
            </section>
          ))}
          <footer>{content.footer}</footer>
        </article>
      )}
    </dialog>
  )
}
