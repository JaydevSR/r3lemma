import { useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { X, type LucideIcon } from 'lucide-react'
import { composingText } from './menus'

export type Action = {
  label: string
  icon: LucideIcon
  run: () => void
  disabled?: boolean
  hint?: string
}

// A short group of real buttons. Keep entry, focus return and an action which
// replaces the group with a native modal in the same keyboard sequence.
export function ActionPopover({
  label,
  hint,
  icon: Icon,
  actions,
  disabled,
  count,
}: {
  label: string
  hint?: string
  icon: LucideIcon
  actions: Action[]
  disabled?: boolean
  count?: number
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, show] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  const initial = actions.find((action) => !action.disabled)
  return (
    <Popover.Root
      modal
      open={open}
      onOpenChange={(next, details) => {
        const event = details.event
        if (event instanceof KeyboardEvent && (event.repeat || composingText(event))) {
          details.cancel()
          return
        }
        show(next)
      }}
    >
      <Popover.Trigger
        className="ws-icon action-trigger"
        ref={trigger}
        type="button"
        aria-label={label}
        aria-description={hint}
        title={hint || label}
        disabled={disabled}
      >
        <Icon size={18} aria-hidden />
        {!!count && <span aria-hidden>{count}</span>}
      </Popover.Trigger>
      <Popover.Portal container={trigger.current?.closest('dialog') ?? undefined}>
        <Popover.Backdrop className="action-backdrop" />
        <Popover.Positioner
          positionMethod="fixed"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="action-positioner"
        >
          <Popover.Popup
            inert={!open}
            className="action-popover ws-popup"
            initialFocus={initial ? first : true}
            aria-label={label}
            onKeyDownCapture={(e) => {
              if (e.altKey || e.ctrlKey || e.metaKey || (e.shiftKey && e.key !== 'Tab')) return
              if (e.key === 'Escape') {
                e.stopPropagation()
                e.preventDefault()
                if (!e.repeat && !composingText(e.nativeEvent)) show(false)
                return
              }
              if (composingText(e.nativeEvent) || !['ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'].includes(e.key))
                return
              const options = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
              const current = options.indexOf(e.target as HTMLButtonElement)
              const offset = e.shiftKey || e.key === 'ArrowUp' ? -1 : 1
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? options.length - 1
                    : (current + offset + options.length) % options.length
              e.preventDefault()
              e.stopPropagation()
              options[next]?.focus()
            }}
          >
            {actions.map((action) => (
              <Popover.Close
                key={action.label}
                type="button"
                ref={action === initial ? first : undefined}
                className="ws-option"
                disabled={action.disabled}
                title={action.hint}
                aria-description={action.hint}
                onClick={() => {
                  trigger.current?.focus({ preventScroll: true })
                  action.run()
                }}
              >
                <action.icon size={16} aria-hidden />
                {action.label}
              </Popover.Close>
            ))}
            <Popover.Close className="ws-option action-close" type="button">
              <X size={16} aria-hidden /> Close
            </Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
