type Duration = 'response' | 'reveal' | 'panel' | 'trace'
const effects = new Set<Animation>()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function cancelEffects() {
  for (const effect of effects) effect.cancel()
  effects.clear()
}

export function keyboardInput() {
  document.documentElement.dataset.input = 'keyboard'
  cancelEffects()
}

// Installed once before either host mounts. Pointer motion can only start a
// new entrance. It cannot replay an already visible piece of the workspace.
export function installMotion() {
  keyboardInput()
  window.addEventListener(
    'keydown',
    (event) => {
      if (!['Control', 'Alt', 'Meta', 'Shift'].includes(event.key)) keyboardInput()
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    () => {
      document.documentElement.dataset.input = 'pointer'
    },
    true,
  )
  reduced.addEventListener('change', cancelEffects)
  window.addEventListener('resize', cancelEffects)
}

export function milliseconds(value: string) {
  const match = /^(\d*\.?\d+)(m?s)$/.exec(value.trim())
  return match ? Number(match[1]) * (match[2] === 's' ? 1000 : 1) : 0
}

// Commit final geometry before calling this. The animation owns presentation
// only, so interruption and hosts without Web Animations need no cleanup path.
export function move(element: HTMLElement, from: string, role: Duration = 'panel', to = 'none') {
  if (reduced.matches || document.documentElement.dataset.input === 'keyboard' || !element.animate) return
  const css = getComputedStyle(element)
  const duration = milliseconds(css.getPropertyValue('--lp-' + role))
  if (!duration) return
  const effect = element.animate([{ transform: from }, { transform: to }], {
    duration,
    easing: css.getPropertyValue('--lp-move').trim() || 'ease-out',
  })
  effects.add(effect)
  const forget = () => effects.delete(effect)
  effect.finished.then(forget, forget)
  return effect
}
