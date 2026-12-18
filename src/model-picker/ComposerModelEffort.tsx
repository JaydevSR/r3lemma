// Adapted from T3 Code v0.1.16, chat/ComposerModelEffort.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { Check, LockKeyhole, Zap } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { ModelInfo } from '../platform/desktop'
import { effortLabel, options, parse, unsupported } from './choices'

function moveBetweenRows(e: KeyboardEvent, previous: string, next: string) {
  if (e.key !== previous && e.key !== next) return
  e.preventDefault()
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]'))
  const from = rows.indexOf(document.activeElement as HTMLButtonElement)
  const target = rows[(from + (e.key === previous ? -1 : 1) + rows.length) % rows.length]
  target?.focus()
  target?.click()
}

function ColumnRow(props: { label: string; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      data-effort-level={props.label}
      tabIndex={props.selected ? 0 : -1}
      className="model-option-row"
      onClick={props.onPick}
    >
      <span>{props.label}</span>
      {props.selected && <Check size={14} aria-hidden />}
    </button>
  )
}

function SpeedSegment(props: { checked: boolean; label: string; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.checked}
      tabIndex={props.checked ? 0 : -1}
      onClick={props.onPick}
    >
      {props.label === 'Priority' && <Zap size={12} fill="currentColor" aria-hidden />}
      {props.label}
    </button>
  )
}

type Props = {
  value: string
  info?: ModelInfo
  onChange: (value: string) => void
}

export function EffortColumn({ value, info, onChange }: Props) {
  const { base, model, effort, priority } = parse(value)
  const stale = unsupported(value, info)
  return (
    <>
      <div className="model-column-label">
        <span>Effort</span>
        <span title={model}>{info?.name || model}</span>
      </div>
      {stale ? (
        <button className="model-option-row" type="button" onClick={() => onChange(base)}>
          Reset model options
        </button>
      ) : info?.efforts.length ? (
        <div
          role="radiogroup"
          aria-label="Reasoning effort"
          className="model-levels"
          onKeyDown={(e) => moveBetweenRows(e, 'ArrowUp', 'ArrowDown')}
        >
          {['', ...info.efforts].map((level) => (
            <ColumnRow
              key={level}
              label={level ? effortLabel(level) : 'Provider default'}
              selected={effort === level}
              onPick={() => onChange(base + options(level, priority))}
            />
          ))}
        </div>
      ) : (
        <div className="model-empty">{model ? 'No effort levels' : 'Choose a model'}</div>
      )}
    </>
  )
}

export function PickerFooter({ value, info, onChange, close }: Props & { close: () => void }) {
  const { base, effort, priority } = parse(value)
  return (
    <div className="model-footer">
      {info?.priority && !unsupported(value, info) ? (
        <>
          <div
            role="radiogroup"
            aria-label="Service tier"
            className="model-speed"
            onKeyDown={(e) => moveBetweenRows(e, 'ArrowLeft', 'ArrowRight')}
          >
            <SpeedSegment
              checked={!priority}
              label="Standard"
              onPick={() => onChange(base + options(effort, false))}
            />
            <SpeedSegment
              checked={priority}
              label="Priority"
              onPick={() => onChange(base + options(effort, true))}
            />
          </div>
          {priority && <span className="model-cost">May use more credits</span>}
        </>
      ) : (
        <span className="model-privacy">
          <LockKeyhole size={13} />
          Text only
        </span>
      )}
      <button className="model-done" type="button" onClick={close}>
        Done
      </button>
    </div>
  )
}
