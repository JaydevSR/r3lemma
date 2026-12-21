import { useLayoutEffect, useRef } from 'react'
import { BookOpen, GitFork, MessagesSquare, Network } from 'lucide-react'
import { move } from './motion'

const icons = [GitFork, Network, BookOpen, MessagesSquare]

export function ViewTabs({
  titles,
  current,
  switchTo,
  disabled,
}: {
  titles: readonly string[]
  current: number
  switchTo: (index: number) => void
  disabled?: boolean
}) {
  const tabs = useRef<HTMLElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const previous = useRef(current)
  const travel = useRef<Animation | undefined>(undefined)
  useLayoutEffect(() => {
    const nav = tabs.current!
    const rule = marker.current!
    const active = nav.querySelector<HTMLElement>('[aria-current]')!
    // Transform a fixed-width rule. Neither the journey nor its endpoint
    // should change the layout of the view we're about to read.
    let destination = ''
    function place(animate: boolean) {
      const origin = nav.getBoundingClientRect().left
      const width = rule.offsetWidth
      if (!width) return
      const transform = (box: DOMRect) =>
        'translateX(' + (box.left - origin) + 'px) scaleX(' + box.width / width + ')'
      const next = transform(active.getBoundingClientRect())
      if (next === destination) return
      destination = next
      // On reversal, take the visible position before canceling the old trip.
      const from = animate && rule.style.transform ? transform(rule.getBoundingClientRect()) : undefined
      travel.current?.cancel()
      rule.style.transform = next
      travel.current = from && from !== next ? move(rule, from, 'panel', next) : undefined
    }
    place(previous.current !== current)
    previous.current = current
    const observer = new ResizeObserver(() => place(false))
    observer.observe(nav)
    for (const button of nav.querySelectorAll('button')) observer.observe(button)
    return () => observer.disconnect()
  }, [current])
  return (
    <nav ref={tabs} className="views" aria-label="Views">
      {titles.map((title, i) => {
        const Icon = icons[i]
        return (
          <button
            key={title}
            type="button"
            title={title + ' (' + (i + 1) + ')'}
            aria-label={title}
            aria-current={current === i ? 'page' : undefined}
            disabled={disabled}
            onClick={() => switchTo(i)}
          >
            <Icon size={16} aria-hidden />
            <span>{title}</span>
          </button>
        )
      })}
      <div ref={marker} className="view-marker" aria-hidden />
    </nav>
  )
}
