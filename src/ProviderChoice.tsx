// Adapted from T3 Code v0.1.16, chat/ProviderModelPicker.tsx and ComposerModelEffort.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ChevronDown, Zap, Save, CircleAlert } from 'lucide-react'
import type { ProviderStatus } from './platform/desktop'
import { ProviderIcon } from './ProviderIcon'
import { composingText } from './desktop/menus'
import { choiceError, destination, effortLabel, isSimulated, modelForId, parse } from './model-picker/choices'
import { EffortGlyph } from './model-picker/EffortGlyph'
import { ModelPickerContent } from './model-picker/ModelPickerContent'
import './provider-choice.css'

export { choiceError, destination, isSimulated, useProviders, publishProviders } from './model-picker/choices'

type Props = {
  label: string
  value: string
  onChange: (choice: string) => void
  simulated?: string[]
  origin?: string
  setup?: (provider?: ProviderStatus['provider']) => void
  providers: ProviderStatus[] | undefined
}

export function ProviderChoice({ label, value, onChange, simulated = [], providers, origin, setup }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { provider, port, model, effort, priority } = parse(value)
  const entry = providers?.find((p) => p.provider === provider)
  const info = provider === 'local' && port !== String(entry?.port) ? undefined : modelForId(entry, model)
  const title = value ? destination(value) : 'Choose a destination'
  const levels = info?.efforts.filter((level) => level !== 'max') ?? []
  const bars = levels.indexOf(effort) + 1
  const displayName =
    info?.name ||
    (provider === 'sim' && simulated.length === 1 ? 'Simulation' : model) ||
    (label === 'Conversation' ? 'Local only' : 'Choose model')
  const unavailable = value && providers && choiceError(value, providers)
  const description = [
    title,
    origin,
    info?.efforts.length && !effort ? 'Provider default effort' : '',
    info?.priority && !priority ? 'Standard speed' : '',
    unavailable,
  ]
    .filter(Boolean)
    .join(' · ')
  // Portal into the native modal. Content portaled to body would be inert behind it.
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next, details) => {
        const event = details.event
        if (!next && event instanceof KeyboardEvent && (event.repeat || composingText(event))) {
          details.cancel()
          return
        }
        setOpen(next)
      }}
      modal
    >
      <Popover.Trigger
        ref={trigger}
        type="button"
        className="model-trigger"
        data-chat-provider-model-picker
        aria-label={[
          label + ' model',
          displayName,
          effort && effortLabel(effort) + ' effort',
          priority && 'Priority',
        ]
          .filter(Boolean)
          .join(' · ')}
        aria-description={description}
        data-unavailable={!!unavailable || undefined}
        title={title}
      >
        {value ? (
          <ProviderIcon provider={provider} size={16} />
        ) : (
          label === 'Conversation' && <Save size={16} aria-hidden />
        )}
        <span data-chat-provider-model-picker-label>{displayName}</span>
        {effort &&
          (bars && levels.length >= 2 ? (
            <EffortGlyph count={levels.length} filled={bars} size="xs" />
          ) : (
            <span className="model-effort-name">{effortLabel(effort)}</span>
          ))}
        {priority && <Zap size={13} fill="currentColor" aria-hidden />}
        {unavailable && <CircleAlert size={14} aria-hidden />}
        <ChevronDown size={13} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal container={trigger.current?.closest('dialog') ?? undefined}>
        <Popover.Backdrop className="model-backdrop" />
        <Popover.Positioner
          positionMethod="fixed"
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={10}
          collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'none' }}
          className="model-positioner"
        >
          <Popover.Popup
            className="model-popup ws-popup"
            inert={!open}
            aria-label={'Choose ' + label + ' model'}
            initialFocus={matchMedia('(pointer: coarse)').matches ? true : search}
            onKeyDownCapture={(e) => {
              if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
                // Fast keyboard traversal can overtake Base UI's deferred guards.
                // Use the visible ends of the current pane, including manual entry.
                const options = Array.from(
                  e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,[tabindex]'),
                ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'))
                const first = options[0],
                  last = options.at(-1)
                const next =
                  e.shiftKey && e.target === first ? last : !e.shiftKey && e.target === last ? first : null
                if (next) {
                  e.preventDefault()
                  e.stopPropagation()
                  next.focus()
                }
                return
              }
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              if (!e.repeat && !composingText(e.nativeEvent)) setOpen(false)
            }}
          >
            <ModelPickerContent
              value={value}
              setup={
                setup &&
                ((provider) => {
                  setOpen(false)
                  setup(provider)
                })
              }
              onChange={(choice) => {
                onChange(choice)
                // The simulation destination has no follow-up effort or speed choice.
                const next = parse(choice)
                const info = modelForId(
                  providers?.find((p) => p.provider === next.provider),
                  next.model,
                )
                if (
                  (!value && !info?.efforts.length && !info?.priority) ||
                  (simulated.length === 1 && isSimulated(choice))
                )
                  setOpen(false)
              }}
              simulated={simulated}
              providers={providers}
              searchInputRef={search}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
