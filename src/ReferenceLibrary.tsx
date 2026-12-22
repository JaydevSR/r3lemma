import { RichText } from './RichText'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, Link2, Plus, X } from 'lucide-react'
import type { Item, Link } from './model'
import { icons, plural, searchable, SearchBox, type ResearchViewProps } from './ResearchView'
import { sourceUrl } from './references'
import './references.css'

type Usage = { item: Item; link: Link }
const groups = ['Sections', 'Knowledge', 'Citations'] as const
type UsageGroup = (typeof groups)[number] | 'Links'
const distinct = (all: Usage[]) => new Set(all.map(({ item }) => item.id)).size

const headings = {
  Sections: 'Citing sections',
  Knowledge: 'Citing knowledge items',
  Citations: 'Citation locations',
  Links: 'All project links',
}
const noun = { Sections: 'section', Knowledge: 'knowledge item', Citations: 'citation' }

export function References({
  project,
  onOpen,
  onAdd,
  onLink,
  onSelect,
  selected,
  inspecting,
}: ResearchViewProps & { inspecting: boolean }) {
  const search = useRef<HTMLInputElement>(null),
    last = useRef<HTMLButtonElement | null>(null)
  const expandedBy = useRef<HTMLButtonElement | null>(null)
  const inspected = useRef(false)
  const [sort, setSort] = useState('usage')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<{ id: string; group: UsageGroup } | null>(null)
  // An item can cite two passages. Keep both links, but count the item once.
  const sources = useMemo(() => {
    const items = new Map(project.items.map((item) => [item.id, item]))
    const uses = new Map<string, Usage[]>()
    function record(link: Link, sourceId: string, otherId: string) {
      if (items.get(sourceId)?.kind !== 'Reference') return
      const item = items.get(otherId)
      if (!item) return
      if (!uses.has(sourceId)) uses.set(sourceId, [])
      uses.get(sourceId)!.push({ item, link })
    }
    for (const link of project.links) {
      record(link, link.to, link.from)
      record(link, link.from, link.to)
    }
    return project.items
      .filter((item) => item.kind === 'Reference')
      .map((ref) => {
        const links = uses.get(ref.id) || []
        const citations = links.filter(({ link }) => link.to === ref.id && link.label === 'Cites')
        const byGroup = {
          Sections: citations.filter((u) => u.item.kind === 'Section'),
          Knowledge: citations.filter((u) => u.item.kind !== 'Section'),
          Citations: citations,
          Links: links,
        }
        const text =
          searchable(ref) +
          ' ' +
          links
            .map(({ item, link }) => [item.title, link.locator, link.label].join(' '))
            .join(' ')
            .toLowerCase()
        return { ref, byGroup, text }
      })
  }, [project])
  const filtered = sources
    .filter((r) => r.text.includes(query.toLowerCase().trim()))
    .sort((a, b) => {
      const title = a.ref.title.localeCompare(b.ref.title)
      if (sort === 'title') return title
      if (sort === 'year') return (parseInt(b.ref.year || '') || 0) - (parseInt(a.ref.year || '') || 0) || title
      if (sort === 'updated') return b.ref.updated.localeCompare(a.ref.updated) || title
      return b.byGroup.Citations.length - a.byGroup.Citations.length || title
    })

  useLayoutEffect(() => {
    const back = inspected.current && !inspecting
    inspected.current = inspecting
    if (!back) return
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body || document.querySelector('dialog[open],[role=dialog]')) return
      // An edit can filter out the exact row which opened the inspector.
      const target = last.current?.isConnected ? last.current : search.current
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [inspecting])

  function showItem(button: HTMLButtonElement, id: string, referenceId = id) {
    last.current = button
    onOpen(id)
    onSelect(referenceId)
  }
  function toggle(button: HTMLButtonElement, id: string, group: UsageGroup) {
    onSelect(id)
    expandedBy.current = button
    setOpen(open?.id === id && (group === 'Links' || open.group === group) ? null : { id, group })
  }
  function collapse() {
    setOpen(null)
    const trigger = expandedBy.current?.isConnected ? expandedBy.current : search.current
    trigger?.focus({ preventScroll: true })
    trigger?.scrollIntoView({ block: 'nearest' })
  }
  function targets(ref: Item, rows: Usage[]) {
    return rows.map(({ item, link }) => {
      const Icon = icons[item.kind]
      const outgoing = link.from === ref.id
      return (
        <button
          className="kg-usage-row"
          data-kind={item.kind}
          key={link.id}
          data-link={link.id}
          onClick={(e) => showItem(e.currentTarget, item.id, ref.id)}
        >
          <Icon size={16} />
          <span>
            <strong>
              <RichText compact>{item.title}</RichText>
            </strong>
            <small>
              {item.kind} · {outgoing ? 'Outgoing' : 'Incoming'} · {link.label}
            </small>
          </span>
          <span className="kg-locator">{link.locator || 'No location recorded'}</span>
          <ArrowRight size={16} />
        </button>
      )
    })
  }
  const shortCount = (query.trim() ? filtered.length + ' of ' : '') + plural(sources.length, 'source')
  return (
    <div className="kg-root kg-library">
      <div className="kg-bar">
        <div className="kg-heading">
          <small role="status">{shortCount}</small>
          <h1>References</h1>
        </div>
        <SearchBox name="Search references" inputRef={search} value={query} change={setQuery} />
        <select
          className="ws-input"
          aria-label="Sort references"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="usage">Most citations</option>
          <option value="title">Title A–Z</option>
          <option value="year">Newest year</option>
          <option value="updated">Recently edited</option>
        </select>
        <button className="ws-btn" onClick={onAdd}>
          <Plus /> Add reference
        </button>
      </div>
      <div
        className="kg-scroll"
        role="region"
        aria-label="Reference library"
        onKeyDown={(e) => {
          if (
            e.key === 'Escape' &&
            !e.defaultPrevented &&
            !e.nativeEvent.isComposing &&
            e.keyCode !== 229 &&
            !e.repeat &&
            open &&
            filtered.some(({ ref }) => ref.id === open.id)
          ) {
            e.preventDefault()
            e.stopPropagation()
            collapse()
          }
        }}
      >
        {!filtered.length ? (
          <div className="kg-empty">
            <BookOpen size={28} />
            <strong>{sources.length ? 'No matching references' : 'Your reference library is empty'}</strong>
            {sources.length ? (
              <button
                className="ws-btn"
                onClick={() => {
                  setQuery('')
                  search.current?.focus()
                }}
              >
                Show all references
              </button>
            ) : (
              <p>Add a source and link it to a section or a specific finding.</p>
            )}
          </div>
        ) : (
          <div className="kg-table">
            <div className="kg-ref-grid kg-headers" aria-hidden="true">
              <span>Source</span>
              {groups.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
            {filtered.map(({ ref, byGroup }) => {
              const expanded = open?.id === ref.id
              const source = sourceUrl(ref.url)
              const connected = byGroup.Links.length
              const usage = 'kg-uses-' + ref.id
              const title = 'kg-reference-' + ref.id
              return (
                <article
                  className="kg-ref-row"
                  key={ref.id}
                  data-id={ref.id}
                  aria-labelledby={title}
                  aria-current={selected === ref.id ? 'true' : undefined}
                >
                  <div className="kg-ref-grid">
                    <div className="kg-description">
                      <BookOpen size={18} />
                      <div>
                        <h2 id={title}>
                          <button className="kg-ref-title" onClick={(e) => showItem(e.currentTarget, ref.id)}>
                            <RichText compact>{ref.title}</RichText>
                          </button>
                        </h2>
                        <p className="kg-citation">
                          <span>
                            <RichText compact>{ref.citation || 'No citation recorded'}</RichText>
                          </span>
                          {ref.year && <span> · {ref.year}</span>}
                        </p>
                        {!connected && <small className="kg-unused">No project links</small>}
                        {connected > 0 && byGroup.Citations.length === 0 && (
                          <small className="kg-unused">{plural(connected, 'other link')}</small>
                        )}
                      </div>
                    </div>
                    {groups.map((group) => {
                      const count = group === 'Citations' ? byGroup.Citations.length : distinct(byGroup[group])
                      const name = plural(count, noun[group])
                      return (
                        <button
                          key={group}
                          className="kg-count"
                          aria-expanded={expanded && open.group === group}
                          aria-controls={expanded ? usage : undefined}
                          aria-label={ref.title + ' · ' + name}
                          onClick={(e) => toggle(e.currentTarget, ref.id, group)}
                        >
                          <strong>{count}</strong> <span>{name.slice(String(count).length + 1)}</span>
                        </button>
                      )
                    })}
                    <button
                      className="ws-icon kg-link-ref"
                      title="Link reference"
                      aria-label={'Link ' + ref.title}
                      onClick={() => {
                        onSelect(ref.id)
                        onLink(ref.id)
                      }}
                    >
                      <Link2 size={16} />
                    </button>
                    <button
                      className="ws-icon kg-book"
                      onClick={(e) => toggle(e.currentTarget, ref.id, 'Links')}
                      aria-label={(expanded ? 'Hide usage for ' : 'Show usage for ') + ref.title}
                      title={expanded ? 'Hide usage' : 'Show usage and source address'}
                      aria-controls={expanded ? usage : undefined}
                      aria-expanded={expanded}
                    >
                      {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                  </div>
                  {expanded && (
                    <div className="kg-usage ws-reveal" id={usage}>
                      <div className="kg-usage-head">
                        <h3>{headings[open.group]}</h3>
                        <button
                          className="ws-icon compact"
                          aria-label="Close usage"
                          title="Close usage"
                          onClick={collapse}
                        >
                          <X size={15} />
                        </button>
                      </div>
                      {!byGroup[open.group].length ? (
                        <div className="kg-unused">
                          <span>{connected ? 'No links in this group.' : 'This source has no project links.'}</span>
                          <button className="ws-btn compact" onClick={() => onLink(ref.id)}>
                            Link reference
                          </button>
                        </div>
                      ) : open.group === 'Links' ? (
                        <>
                          {(['Sections', 'Knowledge'] as const).map(
                            (group) =>
                              byGroup[group].length > 0 && (
                                <section key={group}>
                                  <h4>{headings[group]}</h4>
                                  {targets(ref, byGroup[group])}
                                </section>
                              ),
                          )}
                          {byGroup.Links.length > byGroup.Citations.length && (
                            <section>
                              <h4>Other project links</h4>
                              {targets(
                                ref,
                                byGroup.Links.filter(({ link }) => link.to !== ref.id || link.label !== 'Cites'),
                              )}
                            </section>
                          )}
                        </>
                      ) : (
                        targets(ref, byGroup[open.group])
                      )}
                      {ref.url && (
                        <div className="kg-address">
                          <strong>URL or DOI</strong>
                          <bdi dir="ltr">{ref.url}</bdi>
                          {source ? (
                            <a
                              className="kg-url"
                              href={source}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={'Open source · ' + ref.title}
                            >
                              Open source <ArrowUpRight size={14} />
                            </a>
                          ) : (
                            <span>Address unavailable</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
