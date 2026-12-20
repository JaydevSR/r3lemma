import { useEffect, useRef, useState } from 'react'
import { useCommands, modalOpen } from './menus'

const areas = [
  ['.sidebar', 'Projects'],
  ['.appbar', 'Workspace toolbar'],
  ['.view-frame', 'Main view'],
  ['.compose-region', 'Question'],
  ['.workspace-status', 'Work status'],
] as const
const controls =
  'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"],summary'
function available(el: HTMLElement | null | undefined): el is HTMLElement {
  return (
    !!el?.getClientRects().length &&
    !el.closest('[inert],[hidden]') &&
    !el.matches(':disabled') &&
    getComputedStyle(el).visibility !== 'hidden'
  )
}

export function useWorkspaceFocus() {
  const last = useRef(new WeakMap<HTMLElement, HTMLElement>())
  const [message, announce] = useState('')
  useEffect(() => {
    function remember(e: FocusEvent) {
      if (!(e.target instanceof HTMLElement)) return
      const area = e.target.closest<HTMLElement>(areas.map(([selector]) => selector).join(','))
      if (area) last.current.set(area, e.target)
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])
  function cycle(step: number) {
    if (modalOpen() || document.querySelector('.overlay-open')) return
    const candidates = areas.flatMap(([selector, label]) => {
      const area = document.querySelector<HTMLElement>(selector)
      if (!available(area)) return []
      const recent = last.current.get(area)
      const current = available(recent) && area.contains(recent) ? recent : undefined
      const first = area.querySelector<HTMLElement>(
        '.question-input,.tree-map,.kg-point[tabindex="0"],.discussion-log,.project.is-active',
      )
      const target =
        current ??
        (available(first) ? first : Array.from(area.querySelectorAll<HTMLElement>(controls)).find(available))
      return target ? [{ area, label, target }] : []
    })
    if (!candidates.length) return
    const source = (document.activeElement as HTMLElement | null)?.closest(
      areas.map(([selector]) => selector).join(','),
    )
    const at = candidates.findIndex((a) => a.area === source)
    const next = candidates[((at < 0 && step < 0 ? 0 : at) + step + candidates.length) % candidates.length]
    next.target.focus()
    announce(next.label)
  }
  useCommands({ nextArea: { run: () => cycle(1) }, previousArea: { run: () => cycle(-1) } })
  return message
}

export function projectKeys(e: React.KeyboardEvent) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const choices = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>('.project:not(:disabled)'),
  ).filter(available)
  const at = choices.indexOf(e.target as HTMLButtonElement)
  if (at < 0) return
  e.preventDefault()
  const n =
    e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)
  choices[Math.max(0, Math.min(n, choices.length - 1))].focus()
}
