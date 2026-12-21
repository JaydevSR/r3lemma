import { Maximize, Minus, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import './map.css'

export function MapTools({
  name,
  scale,
  zoom,
  fit,
  children,
}: {
  name: 'tree' | 'graph'
  scale: number
  zoom: (factor: number) => void
  fit: () => void
  children?: ReactNode
}) {
  const factor = name === 'graph' ? 1.25 : 1.2
  return (
    <div role="group" aria-label="Map controls" className="map-tools tree-bar">
      {children}
      <button
        className="ws-icon"
        type="button"
        aria-label="Zoom out"
        title="Zoom out (-)"
        onClick={() => zoom(1 / factor)}
      >
        <Minus />
      </button>
      <button
        className="scale ws-btn quiet"
        type="button"
        title="Reset zoom"
        aria-label={'Reset zoom · ' + Math.round(scale * 100) + '%'}
        onClick={() => zoom(1 / scale)}
      >
        {Math.round(scale * 100)}%
      </button>
      <button
        className="ws-icon"
        type="button"
        aria-label="Zoom in"
        title="Zoom in (+)"
        onClick={() => zoom(factor)}
      >
        <Plus />
      </button>
      <button
        className="ws-icon"
        type="button"
        aria-label={'Fit ' + name}
        title={'Fit ' + name + ' (0)'}
        onClick={fit}
      >
        <Maximize />
      </button>
    </div>
  )
}
