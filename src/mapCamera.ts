import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { move } from './motion'

export type Camera = { x: number; y: number; scale: number }
type Point = { x: number; y: number }

const transform = ({ x, y, scale }: Camera) => 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')'
export function zoomAt(old: Camera, center: Point, scale: number): Camera {
  return {
    scale,
    x: center.x + ((old.x - center.x) * scale) / old.scale,
    y: center.y + ((old.y - center.y) * scale) / old.scale,
  }
}

function dots(viewport: HTMLElement) {
  const update = () => {
    const grid = getComputedStyle(viewport).getPropertyValue('--lp-grid').trim()
    const dot =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="1" fill="' +
      grid +
      '"/></svg>'
    viewport.style.setProperty('--map-dots', 'url("data:image/svg+xml,' + encodeURIComponent(dot) + '")')
  }
  update()
  const observer = new MutationObserver(update)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-contrast'] })
  return () => observer.disconnect()
}

// The diagram has one transform for both nodes and connections. Panning is
// independent of React rendering. A grab during Fit begins at the visible
// matrix, even though the destination has already been committed underneath.
export function useMapCamera(maxScale: number) {
  const viewport = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const current = useRef<Camera>({ x: 0, y: 0, scale: 1 })
  const animation = useRef<Animation>(undefined)
  const drag = useRef<{ id: number; dx: number; dy: number }>(undefined)
  const [scale, setScale] = useState(1)

  const visible = useCallback(() => {
    const element = world.current
    if (!element || animation.current?.playState !== 'running') return current.current
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform)
    return { x: matrix.e, y: matrix.f, scale: matrix.a }
  }, [])
  const place = useCallback(
    (camera: Camera, animate = false) => {
      const element = world.current
      if (!element) return
      const from = animate ? transform(visible()) : undefined
      animation.current?.cancel()
      animation.current = undefined
      const to = transform(camera)
      element.style.transform = to
      if (camera.scale !== current.current.scale) setScale(camera.scale)
      current.current = camera
      if (from && from !== to) animation.current = move(element, from, 'panel', to)
    },
    [visible],
  )
  const zoom = useCallback(
    (factor: number, center?: Point) => {
      const el = viewport.current!
      const direct = !!center
      const old = direct ? visible() : current.current
      const next = Math.min(maxScale, Math.max(0.1, old.scale * factor))
      place(zoomAt(old, center ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 }, next), !direct)
    },
    [maxScale, place, visible],
  )
  useLayoutEffect(() => {
    const el = viewport.current!
    const cleanup = dots(el)
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1
      if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect()
        zoom(Math.exp(-event.deltaY * unit * 0.008), { x: event.clientX - rect.x, y: event.clientY - rect.y })
      } else {
        const old = visible()
        place({
          ...old,
          x: old.x - (event.shiftKey ? event.deltaY : event.deltaX) * unit,
          y: old.y - (event.shiftKey ? 0 : event.deltaY) * unit,
        })
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      cleanup()
      el.removeEventListener('wheel', wheel)
      animation.current?.cancel()
    }
  }, [place, zoom, visible])

  const pan = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button,input,select,a,textarea')) return
      const position = visible()
      place(position)
      drag.current = { id: e.pointerId, dx: e.clientX - position.x, dy: e.clientY - position.y }
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.dataset.moving = 'true'
      e.currentTarget.closest<HTMLElement>('[data-map]')?.focus({ preventScroll: true })
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const offset = drag.current
      if (offset?.id !== e.pointerId) return
      place({ x: e.clientX - offset.dx, y: e.clientY - offset.dy, scale: current.current.scale })
    },
    onLostPointerCapture(e: PointerEvent<HTMLDivElement>) {
      if (drag.current?.id !== e.pointerId) return
      drag.current = undefined
      delete e.currentTarget.dataset.moving
    },
  }
  return { viewport, world, scale, current, place, zoom, pan }
}
