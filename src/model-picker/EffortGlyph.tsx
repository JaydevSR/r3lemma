// Adapted from T3 Code v0.1.16, apps/web/src/components/chat/EffortGlyph.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md for the MIT license.
const GLYPH_HEIGHT_SM = 14
const GLYPH_HEIGHT_XS = 12
// Bars stop this far above the box's bottom, which puts their flat base on the text baseline.
const BASELINE_INSET = 2

/** Bar heights that rise by one whole-pixel step, from about half height up to `maxBar`. */
function effortBarHeights(count: number, maxBar: number): number[] {
  // Rounding each bar separately mixes 1px and 2px steps, so round the step once.
  const step = Math.max(1, Math.round(maxBar / 2 / Math.max(count - 1, 1)))
  return Array.from({ length: count }, (_, index) => maxBar - (count - 1 - index) * step)
}

/**
 * Rising bars on whole pixels so they stay sharp on 1x displays. Color follows the text.
 * The box is centered like the icons beside it. The bars sit on the text baseline inside it.
 */
export function EffortGlyph(props: { count: number; filled: number; size?: 'xs' | 'sm' }) {
  const height = props.size === 'xs' ? GLYPH_HEIGHT_XS : GLYPH_HEIGHT_SM
  const step = 4
  const width = step * props.count - 2
  const maxBar = height - BASELINE_INSET
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ width, height, flexShrink: 0 }}
      data-composer-effort-glyph
    >
      {effortBarHeights(props.count, maxBar).map((barHeight, index) => {
        const x = index * step
        return (
          <rect
            key={x}
            x={x}
            y={maxBar - barHeight}
            width={2}
            height={barHeight}
            fill="currentColor"
            opacity={index < props.filled ? 1 : 0.4}
          />
        )
      })}
    </svg>
  )
}
