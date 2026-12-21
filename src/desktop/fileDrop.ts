import { useEffect, useLayoutEffect, useRef } from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { modalOpen } from './menus'

type Receiver = { element: HTMLElement; inspect: (paths: string[]) => void }
const receivers = new Set<Receiver>()
function receiver() {
  const modal = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
  return Array.from(receivers)
    .reverse()
    .find((r) => r.element.isConnected && (!modal || modal.contains(r.element)))
}
let gesture: Receiver | null | undefined
let hint: HTMLElement | undefined

function clear() {
  gesture?.element.removeAttribute('data-file-drop')
  hint?.remove()
  hint = undefined
  gesture = undefined
}

// One native listener for the entire window. A gesture belongs to the view
// where it started, even if a dialog or a new conversation opens mid-drag.
export function useDesktopFileDrop() {
  useEffect(() => {
    let live = true
    const off = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (!live) return
      if (document.body.classList.contains('presenting')) return clear()
      if (payload.type === 'leave') return clear()
      if (payload.type === 'enter') {
        clear()
        if (!payload.paths.length) return
        gesture = receiver() ?? null
      }
      if (gesture === undefined) return
      const { x, y } = payload.position.toLogical(window.devicePixelRatio)
      const under = document.elementFromPoint(x, y)
      const dialog = under?.closest('dialog[open]')
      const valid =
        gesture &&
        gesture === receiver() &&
        gesture.element.isConnected &&
        !gesture.element.closest('[inert]') &&
        (!modalOpen() || (dialog?.contains(gesture.element) && !document.querySelector('.ws-popup:not([inert])')))
      const inside = !!(valid && gesture?.element.contains(under))
      if (payload.type === 'drop') {
        const owner = gesture
        clear()
        if (inside && payload.paths.length) owner?.inspect(payload.paths)
        return
      }
      if (valid) gesture?.element.setAttribute('data-file-drop', inside ? 'inside' : 'outside')
      else gesture?.element.removeAttribute('data-file-drop')
      const host = dialog ?? Array.from(document.querySelectorAll('dialog[open]')).at(-1) ?? document.body
      if (!hint) {
        hint = document.createElement('div')
        hint.className = 'file-drop-hint'
        hint.setAttribute('role', 'status')
      }
      const text = inside
        ? 'Drop to review files locally'
        : valid
          ? 'Move to the outlined area to review files locally'
          : 'Files can’t be dropped here'
      hint.dataset.state = inside ? 'inside' : valid ? 'outside' : 'blocked'
      if (hint.parentElement !== host) host.appendChild(hint)
      if (hint.textContent !== text) hint.textContent = text
    })
    window.addEventListener('blur', clear)
    return () => {
      live = false
      clear()
      window.removeEventListener('blur', clear)
      void off.then((unlisten) => unlisten())
    }
  }, [])
}

export function useFileTarget(
  key: string,
  surface: 'question' | 'attachments' | undefined,
  inspect: (paths: string[]) => void,
) {
  const box = useRef<HTMLDivElement>(null)
  const attachments = useRef<HTMLDivElement>(null)
  const current = useRef(inspect)
  useLayoutEffect(() => {
    current.current = inspect
  })
  useLayoutEffect(() => {
    if (!surface) return
    const element = surface === 'question' ? box.current : attachments.current
    if (!element) return
    const target: Receiver = { element, inspect: (paths) => current.current(paths) }
    receivers.add(target)
    return () => {
      clear()
      receivers.delete(target)
    }
  }, [key, surface])
  return { box, attachments }
}
