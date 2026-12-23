import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { composingText, modalOpen } from './menus'
import { updateDisplay, useDisplay } from './layout'
import { applyAppearance } from '../preferences'

export function useAppearance(report: (message: string) => void) {
  const { theme: preference, contrast } = useDisplay()
  const [system] = useState(() => matchMedia('(prefers-color-scheme: dark)'))
  const [dark, setDark] = useState(system.matches)
  const theme = preference === 'system' ? (dark ? 'dark' : 'light') : preference
  useEffect(() => {
    const update = () => setDark(system.matches)
    system.addEventListener('change', update)
    update()
    return () => system.removeEventListener('change', update)
  }, [system])
  useLayoutEffect(() => {
    applyAppearance(theme, contrast)
  }, [theme, contrast])
  useEffect(() => {
    void getCurrentWindow()
      .setTheme(preference === 'system' ? null : preference)
      .catch(() => {
        // Some window managers always use the system frame.
      })
  }, [preference])
  const control = (
    <select
      aria-label="Appearance"
      className="theme-choice"
      title="Appearance"
      value={preference}
      onChange={(event) => report(updateDisplay({ theme: event.target.value as typeof preference }))}
    >
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  )
  return { theme, control }
}

const minWidth = 210
const defaultWidth = 240
const clamp = (width: number, max: number) => Math.round(Math.max(minWidth, Math.min(max, width)))

export function useProjectsPane(report: (message: string) => void) {
  const [windowWidth, resize] = useState(window.innerWidth)
  const [docked, dock] = useState(() => {
    try {
      return localStorage.getItem('projects-collapsed') !== 'true'
    } catch {
      return true
    }
  })
  const [overlay, reveal] = useState(false)
  const { pane } = useDisplay()
  const [live, adjust] = useState<number>()
  const preferred = live ?? pane
  const change = (width: number) => report(updateDisplay({ pane: width }))
  const metric = useRef<HTMLSpanElement>(null)
  const [contentWidth, measure] = useState(640)
  const drag = useRef<{ id: number; width?: number } | null>(null)
  const [resizing, setResizing] = useState(false)
  const narrow = windowWidth <= contentWidth + 220
  const maxWidth = Math.max(minWidth, Math.min(480, windowWidth - contentWidth))
  const width = clamp(preferred, maxWidth)
  const expanded = narrow ? overlay : docked
  const toggle = useRef<HTMLButtonElement>(null)
  const collapse = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const probe = metric.current!
    const observer = new ResizeObserver(() =>
      measure(Math.max(640, Math.ceil(probe.getBoundingClientRect().width) + 160)),
    )
    observer.observe(probe)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const update = () => resize(window.innerWidth)
    window.addEventListener('resize', update)
    update()
    return () => window.removeEventListener('resize', update)
  }, [])
  useEffect(() => {
    if (!narrow) reveal(false)
    if (narrow || !expanded) {
      drag.current = null
      adjust(undefined)
      setResizing(false)
    }
  }, [narrow, expanded])
  function expand(show: boolean) {
    if (narrow) reveal(show)
    else {
      dock(show)
      try {
        localStorage.setItem('projects-collapsed', String(!show))
        report('')
      } catch {
        report('Could not save sidebar visibility. This change applies only to this window.')
      }
    }
    if (narrow || document.activeElement?.closest('.sidebar, .show-projects')) {
      requestAnimationFrame(() => (show ? collapse : toggle).current?.focus({ preventScroll: true }))
    }
  }
  useEffect(() => {
    if (!narrow || !overlay) return
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !composingText(e) && !e.defaultPrevented && !modalOpen()) {
        e.preventDefault()
        e.stopPropagation()
        expand(false)
      }
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [narrow, overlay])
  const style = { '--projects-width': width + 'px' } as CSSProperties
  const separator = !narrow && expanded && (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Projects pane width"
      aria-controls="projects-pane"
      aria-keyshortcuts="ArrowLeft ArrowRight Home End Enter"
      tabIndex={0}
      aria-valuenow={width}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuetext={width + ' pixels'}
      className="projects-resizer"
      title="Resize Projects · Double-click or press Enter to reset"
      onDoubleClick={() => change(defaultWidth)}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
        const sizes: Record<string, number> = {
          ArrowLeft: width - 10,
          ArrowRight: width + 10,
          Home: minWidth,
          End: maxWidth,
          Enter: defaultWidth,
        }
        if (!(e.key in sizes)) return
        e.preventDefault()
        e.stopPropagation()
        change(e.key === 'Enter' ? defaultWidth : clamp(sizes[e.key], maxWidth))
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId }
        setResizing(true)
      }}
      onPointerMove={(e) => {
        if (drag.current?.id === e.pointerId) {
          drag.current.width = clamp(e.clientX, maxWidth)
          adjust(drag.current.width)
        }
      }}
      onPointerCancel={() => {
        drag.current = null
        adjust(undefined)
        setResizing(false)
      }}
      onLostPointerCapture={() => {
        if (drag.current?.width !== undefined) change(drag.current.width)
        adjust(undefined)
        drag.current = null
        setResizing(false)
      }}
    />
  )
  return {
    style,
    narrow,
    metric: (
      <span className="projects-label-metric" aria-hidden ref={metric}>
        Project tree · Knowledge graph · References · Conversation
      </span>
    ),
    expanded,
    expand,
    toggle,
    collapse,
    separator,
    resizing,
    overlay: narrow && overlay,
    closeOverlay: () => reveal(false),
  }
}
