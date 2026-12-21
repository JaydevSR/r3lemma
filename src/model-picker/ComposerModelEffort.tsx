// Adapted from T3 Code v0.1.16, chat/ComposerModelEffort.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md.
import { Check, LockKeyhole, SlidersHorizontal, Zap } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { Popover } from '@base-ui/react/popover'
import type { ModelInfo } from '../platform/desktop'
import { EffortGlyph } from './EffortGlyph'
import { effortLabel, options, parse, unsupported } from './choices'

function moveBetweenRows(e: KeyboardEvent, previous: string, next: string) {
  if (
    e.nativeEvent.isComposing ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    (e.key !== previous && e.key !== next)
  )
    return
  e.preventDefault()
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]'))
  const from = rows.indexOf(document.activeElement as HTMLButtonElement)
  const target = rows[(from + (e.key === previous ? -1 : 1) + rows.length) % rows.length]
  target?.focus()
  target?.click()
}

function ColumnRow(props: { count: number; index: number; label: string; selected: boolean; onPick: () => void }) {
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
      <EffortGlyph count={props.count} filled={props.index} />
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
        <div className="model-empty">
          <p>These saved options are unavailable for this model.</p>
          <button className="ws-btn" type="button" onClick={() => onChange(base)}>
            Reset model options
          </button>
        </div>
      ) : info?.efforts.length ? (
        <div
          role="radiogroup"
          aria-label="Reasoning effort"
          className="model-levels"
          onKeyDown={(e) => moveBetweenRows(e, 'ArrowUp', 'ArrowDown')}
        >
          {['', ...info.efforts].map((level, index) => (
            <ColumnRow
              key={level}
              count={info.efforts.length}
              index={index}
              label={level ? effortLabel(level) : 'Provider default'}
              selected={effort === level}
              onPick={() => onChange(base + options(level, priority))}
            />
          ))}
        </div>
      ) : (
        <div className="model-empty">
          {!model
            ? 'Choose a model'
            : info
              ? 'No effort levels'
              : parse(value).provider === 'sim'
                ? 'Simulation runs locally.'
                : 'Manual ID · Options unavailable'}
        </div>
      )}
    </>
  )
}

export function PickerFooter({ value, info, onChange, adjust }: Props & { adjust?: () => void }) {
  const { base, effort, priority } = parse(value)
  return (
    <div className="model-footer">
      {adjust ? (
        <button type="button" className="ws-btn quiet compact" onClick={adjust}>
          <SlidersHorizontal size={16} aria-hidden /> Model options
        </button>
      ) : info?.priority && !unsupported(value, info) ? (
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
      <Popover.Close className="model-done" type="button">
        Done
      </Popover.Close>
    </div>
  )
}
