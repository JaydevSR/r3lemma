// Adapted from T3 Code v0.1.16, chat/ProviderModelPicker.tsx and ComposerModelEffort.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { ChevronDown, Zap } from 'lucide-react'
import type { ProviderStatus } from './platform/desktop'
import { ProviderIcon } from './ProviderIcon'
import { destination, effortLabel, modelForId, parse } from './model-picker/choices'
import { EffortGlyph } from './model-picker/EffortGlyph'
import { ModelPickerContent } from './model-picker/ModelPickerContent'
import './provider-choice.css'

export { choiceError, destination, isSimulated, useProviders, publishProviders } from './model-picker/choices'

type Props = {
  label: string
  value: string
  onChange: (choice: string) => void
  simulated?: string[]
  providers: ProviderStatus[] | undefined
}

export function ProviderChoice({ label, value, onChange, simulated = [], providers }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { provider, port, model, effort, priority } = parse(value)
  const entry = providers?.find((p) => p.provider === provider)
  const info = provider === 'local' && port !== String(entry?.port) ? undefined : modelForId(entry, model)
  const title = value ? destination(value) : 'Choose a destination for this discussion'
  const levels = info?.efforts.filter((level) => level !== 'max') ?? []
  const bars = levels.indexOf(effort) + 1
  const displayName =
    info?.name || (provider === 'sim' && simulated.length === 1 ? 'Simulation' : model) || 'Choose model'
  // Portal into the native modal. Content portaled to body would be inert behind it.
  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal="trap-focus">
      <Popover.Trigger
        ref={trigger}
        type="button"
        className="model-trigger"
        data-chat-provider-model-picker
        aria-label={label + ' model'}
        aria-description={title}
        title={title}
      >
        {value && <ProviderIcon provider={provider} size={16} />}
        <span data-chat-provider-model-picker-label>{displayName}</span>
        {effort &&
          (bars && levels.length >= 2 ? (
            <EffortGlyph count={levels.length} filled={bars} size="xs" />
          ) : (
            <span className="model-effort-name">{effortLabel(effort)}</span>
          ))}
        {priority && <Zap size={13} fill="currentColor" aria-hidden />}
        <ChevronDown size={13} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal container={trigger.current?.closest('dialog') ?? undefined}>
        <Popover.Positioner
          positionMethod="fixed"
          side="top"
          align="start"
          sideOffset={7}
          collisionPadding={10}
          collisionAvoidance={{ side: 'shift', align: 'shift' }}
          className="model-positioner"
        >
          <Popover.Popup
            className="model-popup"
            aria-label={'Choose ' + label + ' model'}
            initialFocus={matchMedia('(pointer: coarse)').matches ? true : search}
            onKeyDownCapture={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
              }
            }}
          >
            <ModelPickerContent
              value={value}
              onChange={(choice) => {
                onChange(choice)
                if (!value) setOpen(false)
              }}
              simulated={simulated}
              providers={providers}
              searchInputRef={search}
              close={() => setOpen(false)}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
