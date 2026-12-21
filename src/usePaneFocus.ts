import { useCallback, useLayoutEffect, useReducer, useRef } from 'react'

// Schedule one focus or selection change with the React update that creates
// its target. Waiting for an animation frame can steal focus after a quick Tab.
// Request a commit even if the user reopens the already selected pane.
export function usePaneFocus() {
  const pending = useRef<() => void>(undefined)
  const [step, advance] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    const place = pending.current
    pending.current = undefined
    place?.()
  }, [step])
  return useCallback((place: () => void) => {
    pending.current = place
    advance()
  }, [])
}
