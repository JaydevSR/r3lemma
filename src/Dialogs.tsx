import { useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X, ChevronRight, Pencil } from 'lucide-react'
import { Match, SearchField, useResults } from './Find'
import { kinds, newItem, entry, uid, now, type Link, type Project, type Kind, type Update } from './model'
import { duplicateReference, sourceUrl } from './references'
import { root } from './workspace'

// Keep keyboard traversal inside the current dialog, including nested editors.
export function wrapDialogTab(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  // Base UI owns the nested focus loop, including its portal sentinels.
  if ((event.target as Element).closest('.ws-popup')) return
  const targets = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      'button,a[href],input,textarea,select,summary,[tabindex],[contenteditable=true]',
    ),
  ).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.getClientRects().length &&
      getComputedStyle(el).visibility !== 'hidden',
  )
  const first = targets[0],
    last = targets.at(-1)
  if (
    !first ||
    document.activeElement === event.currentTarget ||
    document.activeElement === (event.shiftKey ? first : last)
  ) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target?.focus()
  }
}

// In WebView2, Ctrl+Home/End in a read-only textarea can move the selection
// into the page while keeping focus on the field. Keep both ends inside it.
function sourceBoundary(event: React.KeyboardEvent<HTMLDialogElement>) {
  const field = event.target
  if (
    !(field instanceof HTMLTextAreaElement) ||
    !field.readOnly ||
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.keyCode === 229 ||
    (event.key !== 'Home' && event.key !== 'End')
  )
    return
  event.preventDefault()
  const end = event.key === 'End'
  const to = end ? field.value.length : 0
  const from = event.shiftKey
    ? field.selectionDirection === 'backward'
      ? field.selectionEnd
      : field.selectionStart
    : to
  field.setSelectionRange(Math.min(from, to), Math.max(from, to), from > to ? 'backward' : 'forward')
  field.scrollTop = end ? field.scrollHeight : 0
  field.scrollLeft = end && field.wrap === 'off' ? field.scrollWidth : 0
}

// The label stays the name of the action. Its explanatory line can change
// independently and still belongs to the same full-size pointer target.
export function DescribedOption({
  icon,
  description,
  children,
  ...action
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: ReactNode; description: ReactNode }) {
  const hint = useId()
  return (
    <div className="ws-described">
      <button {...action} type="button" className="ws-option" aria-describedby={hint}>
        {icon}
        <span>{children}</span>
      </button>
      <span className="ws-description" id={hint}>
        {description}
      </span>
    </div>
  )
}

export function Modal({
  title,
  children,
  close,
  open = true,
}: {
  title: string
  children: ReactNode
  close?: () => void
  open?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const composing = useRef(false)
  useLayoutEffect(() => {
    if (!open) return
    const d = ref.current!
    const origin = document.activeElement
    const input = origin instanceof HTMLTextAreaElement || origin instanceof HTMLInputElement ? origin : null
    const selection =
      input && input.selectionStart !== null
        ? {
            start: input.selectionStart,
            end: input.selectionEnd,
            direction: input.selectionDirection,
            value: input.value,
          }
        : undefined
    d.showModal()
    const field = d.querySelector<HTMLElement>('[data-focus]:not(:disabled)')
    field?.focus()
    return () => {
      d.close()
      if (origin && !origin.isConnected) {
        queueMicrotask(() => {
          if (document.activeElement !== document.body) return
          const host = document.querySelector('dialog[open]') ?? document
          host
            .querySelector<HTMLElement>(
              '[data-focus]:enabled,.question-input:enabled,.tree-map,.kg-viewport,button:enabled',
            )
            ?.focus({ preventScroll: true })
        })
      }
      if (input?.isConnected && selection && input.value === selection.value && document.activeElement === input) {
        input.setSelectionRange(selection.start, selection.end, selection.direction ?? 'none')
      }
    }
  }, [open])
  return (
    <dialog
      className="ws-modal"
      ref={ref}
      aria-label={title}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={() => {
        composing.current = false
      }}
      onBlur={() => {
        composing.current = false
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        wrapDialogTab(e)
        if (!composing.current) sourceBoundary(e)
        if (
          e.key === 'Escape' &&
          (e.repeat ||
            composing.current ||
            e.nativeEvent.isComposing ||
            e.keyCode === 229 ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey)
        )
          e.preventDefault()
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close?.()
      }}
    >
      <div className="dialog-sheet">
        <div className="dialog-top">
          <h2>{title}</h2>
          {close && (
            <button className="ws-icon" aria-label="Close dialog" title="Close dialog (Esc)" onClick={close}>
              <X />
            </button>
          )}
        </div>
        <div className="dialog-content">{children}</div>
      </div>
    </dialog>
  )
}

function duplicateLink(p: Project, link: Link) {
  return p.links.some(
    (other) =>
      other.id !== link.id &&
      other.from === link.from &&
      other.to === link.to &&
      other.label === link.label &&
      (other.locator || '').trim() === (link.locator || '').trim(),
  )
}

export function Add({
  p,
  mode,
  initial,
  update,
  added,
  create,
}: {
  p: Project
  initial?: string
  update: Update
  added: (id: string) => void
} & (
  | { mode: 'project' | 'section' | 'knowledge' | 'reference'; create: (project: Project) => void }
  | { mode: 'section' | 'knowledge' | 'reference'; create?: never }
)) {
  const [kind, pick] = useState<Kind>(
    mode === 'reference' ? 'Reference' : mode === 'knowledge' ? 'Result' : 'Section',
  )
  const [error, setError] = useState('')
  return (
    <form
      className="dialog-stack"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const get = (k: string) => String(form.get(k) || '').trim()
        const title = get('title')
        if (!title) return setError('Give this item a name.')
        const item = newItem(title, kind, get('parent') || undefined)
        item.objective = get('objective')
        item.summary = get('summary')
        if (kind === 'Reference') {
          item.citation = get('citation')
          item.year = get('year')
          item.url = sourceUrl(get('url')) || ''
          if (get('url') && !item.url) return setError('Enter an HTTP address, DOI or leave the field blank.')
        }
        item.history = [entry('Created ' + title)]
        if (mode === 'project') {
          create({
            id: uid(),
            title,
            color: ['#e9b367', '#94afef', '#b3a5fa', '#68d7b6', '#ee95a7'][p.items.length % 5],
            updated: now(),
            items: [item],
            links: [],
          })
        } else {
          const existing = kind === 'Reference' ? duplicateReference(p.items, item) : undefined
          const to = existing?.id ?? item.id
          const from = get('link')
          if (from === to) return setError('Choose two different items.')
          const link = {
            id: uid(),
            from,
            to,
            label: kind === 'Reference' ? 'Cites' : 'Uses',
            locator: get('locator'),
          }
          if (from && duplicateLink(p, link)) return setError('This link already exists.')
          if (!existing || from) {
            update((d) => {
              if (!existing) d.items.push(item)
              if (from) d.links.push(link)
            })
          }
          added(to)
        }
      }}
    >
      <label className="ws-field">
        {mode === 'project' ? 'Project name' : 'Title'}
        <input
          data-focus
          name="title"
          required
          maxLength={200}
          placeholder={mode === 'section' ? 'e.g. Scaling analysis' : 'Give it a descriptive name'}
        />
      </label>
      {mode === 'section' && (
        <label className="ws-field">
          Parent section
          <select name="parent" defaultValue={initial}>
            {p.items
              .filter((i) => i.kind === 'Section')
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
          </select>
        </label>
      )}
      {mode === 'knowledge' && (
        <label className="ws-field">
          Item type
          <select value={kind} onChange={(e) => pick(e.target.value as Kind)}>
            {kinds
              .filter((k) => k !== 'Section')
              .map((i) => (
                <option key={i}>{i}</option>
              ))}
          </select>
        </label>
      )}
      {kind === 'Section' ? (
        <label className="ws-field">
          Research question or objective
          <textarea name="objective" rows={3} />
        </label>
      ) : (
        <>
          {kind === 'Reference' && (
            <>
              <label className="ws-field">
                Authors and publication
                <input name="citation" />
              </label>
              <label className="ws-field">
                Year
                <input name="year" maxLength={12} />
              </label>
              <label className="ws-field">
                DOI or source URL
                <input name="url" />
              </label>
              <small>Matching references reuse the saved source and keep its publication details.</small>
            </>
          )}
          <label className="ws-field">
            Summary or file location
            <textarea name="summary" rows={3} />
          </label>
          <label className="ws-field">
            Used by
            <select name="link">
              <option value="">Leave unlinked</option>
              {p.items.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
          </label>
          {kind === 'Reference' && (
            <label className="ws-field">
              Page or passage
              <input name="locator" />
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        <button className="ws-btn primary">Create {mode === 'knowledge' ? 'item' : mode}</button>
      </div>
    </form>
  )
}

export function Links({
  p,
  initial,
  update,
  close,
}: {
  p: Project
  initial?: string
  update: Update
  close: () => void
}) {
  const item = p.items.find((i) => i.id === initial) ?? root(p)
  const [error, setError] = useState('')
  const start = useRef<HTMLSelectElement>(null)
  const target = item.kind === 'Reference' ? item : p.items.find((i) => i.id !== item.id)
  const initialLink = {
    id: '',
    from: item.kind === 'Reference' ? root(p).id : item.id,
    to: target?.id ?? '',
    label: target?.kind === 'Reference' ? 'Cites' : 'Uses',
    locator: '',
  }
  const [draft, setDraft] = useState<Link>(initialLink)
  const [autoLabel, setAutoLabel] = useState(true)
  const items = new Map(p.items.map((n) => [n.id, n]))
  const options = p.items.map((n) => (
    <option value={n.id} key={n.id}>
      {n.title} · {n.kind}
    </option>
  ))
  const labels = new Set([
    'Uses',
    'Cites',
    'Supports',
    'Supported by',
    'Contradicts',
    'Qualifies',
    'Depends on',
    'Computed from',
    'Computed with',
    'Implemented in',
    'Reports',
    'Reported in',
    'Discusses',
    'Explained by',
    'Related to',
    ...p.links.map((link) => link.label),
  ])
  const connected = p.links.filter((link) => link.from === item.id || link.to === item.id)

  function edit(link: Link) {
    setError('')
    setAutoLabel(!link.id)
    setDraft(link)
    start.current?.focus()
  }

  return (
    <form
      className="dialog-stack"
      onChange={() => setError('')}
      onSubmit={(e) => {
        e.preventDefault()
        const { from, to, label } = draft
        const link = { ...draft, id: draft.id || uid(), locator: (draft.locator || '').trim() }
        if (!to || to === from) return setError('Choose two different items.')
        if (duplicateLink(p, link)) return setError('This link already exists.')
        update((d) => {
          const index = d.links.findIndex((other) => other.id === link.id)
          if (index < 0) d.links.push(link)
          else d.links[index] = link
          d.items
            .find((i) => i.id === from)!
            .history.unshift(entry([label, items.get(to)!.title, link.locator].filter(Boolean).join(' · ')))
        })
        close()
      }}
    >
      <label className="ws-field">
        From
        <select
          ref={start}
          name="from"
          value={draft.from}
          onChange={(e) => setDraft({ ...draft, from: e.target.value })}
        >
          {options}
        </select>
      </label>
      <label className="ws-field">
        Relationship
        <select
          name="relation"
          value={draft.label}
          onChange={(e) => {
            setAutoLabel(false)
            setDraft({ ...draft, label: e.target.value })
          }}
        >
          {Array.from(labels, (v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label className="ws-field">
        To
        <select
          name="to"
          value={draft.to}
          onChange={(e) => {
            const to = e.target.value
            const label = items.get(to)?.kind === 'Reference' ? 'Cites' : 'Uses'
            setDraft({ ...draft, to, label: autoLabel ? label : draft.label })
          }}
        >
          {options}
        </select>
      </label>
      <label className="ws-field">
        Page, equation or location
        <input
          name="locator"
          value={draft.locator || ''}
          onChange={(e) => setDraft({ ...draft, locator: e.target.value })}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        {draft.id && (
          <button type="button" className="ws-btn" onClick={() => edit(initialLink)}>
            Cancel edit
          </button>
        )}
        <button className="ws-btn primary">{draft.id ? 'Save link' : 'Add link'}</button>
      </div>
      {connected.length > 0 && (
        <div className="kg-links">
          <strong>Links for {item.title}</strong>
          {connected.map((link) => (
            <div key={link.id} className="ws-row" aria-current={link.id === draft.id || undefined}>
              <span>
                {items.get(link.from)?.title} → {link.label} → {items.get(link.to)?.title}
                {link.locator && <small>{link.locator}</small>}
              </span>
              <button type="button" className="ws-icon" title="Edit link" onClick={() => edit(link)}>
                <Pencil />
              </button>
              <button
                type="button"
                className="ws-icon"
                title="Remove link"
                onClick={() => {
                  update((d) => {
                    d.links = d.links.filter((other) => other.id !== link.id)
                  })
                  if (draft.id === link.id) edit(initialLink)
                }}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </form>
  )
}

export function SearchItems({ p, open }: { p: Project; open: (id: string) => void }) {
  const [q, set] = useState('')
  const list = p.items.filter((n) =>
    [n.title, n.summary, n.objective, n.guidance, n.citation, ...n.tasks.map((t) => t.title)]
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase()),
  )
  const results = useResults(list.length, (index) => open(list[index].id), q)
  return (
    <div className="dialog-stack search-layout">
      <SearchField
        results={results}
        label="Find in project"
        query={q}
        change={set}
        hint="Find a section, task or source…"
      />
      <small role="status">
        {list.length} {list.length === 1 ? 'match' : 'matches'}
      </small>
      <div className="ws-find-list" {...results.list} aria-label={list.length ? 'Project items' : undefined}>
        {list.map((i, k) => {
          const option = results.option(k)
          return (
            <button key={i.id} {...option} className={'ws-row ' + (option.className ?? '')}>
              <span>
                <Match text={i.title} query={q} />
              </span>
              <small>{i.kind}</small>
              <ChevronRight size={14} />
            </button>
          )
        })}
        {!list.length && <p>No matching items.</p>}
      </div>
    </div>
  )
}
