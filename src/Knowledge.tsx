import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  FileText,
  Focus,
  FolderTree,
  Lightbulb,
  Link2,
  Maximize,
  Minus,
  Network,
  Plus,
  Search,
  Sigma,
  StickyNote,
  X,
} from 'lucide-react'
import { kinds } from './model'
import type { Item, Kind, Link, Project, Update } from './model'
import { sourceUrl } from './references'
import './knowledge.css'

type Props = {
  project: Project
  selected: string
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onAdd: () => void
  onLink: (id?: string) => void
  update: Update
}

const icons = {
  Section: FolderTree,
  Reference: BookOpen,
  Literature: FileText,
  Data: Database,
  Code: Code2,
  Theory: Sigma,
  Result: Lightbulb,
  Note: StickyNote,
}

function SearchBox({
  name,
  value,
  change,
}: {
  name: string
  value: string
  change: (value: string) => void
}) {
  return (
    <div className="kg-search">
      <Search size={15} aria-hidden />
      <input
        aria-label={name}
        placeholder={name + '…'}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation()
            change('')
          }
        }}
      />
      {value && (
        <button aria-label="Clear search" title="Clear search" onClick={() => change('')}>
          <X size={14} />
        </button>
      )}
    </div>
  )
}

const searchable = (item: Item) =>
  [item.title, item.citation, item.url, item.year, item.objective, item.summary].join(' ').toLowerCase()

type Point = { x: number; y: number }
type View = Point & { scale: number }
const inverses: Record<string, string> = {
  Uses: 'Used by',
  Cites: 'Cited by',
  Reports: 'Reported in',
  'Reported in': 'Reports',
  'Supported by': 'Supports',
  Supports: 'Supported by',
  Discusses: 'Discussed in',
  'Explained by': 'Explains',
  Qualifies: 'Qualified by',
  Contradicts: 'Contradicts',
  'Depends on': 'Required by',
  'Computed with': 'Used to compute',
  'Computed from': 'Input to',
  'Implemented in': 'Implements',
  'Related to': 'Related to',
}
const clampZoom = (value: number) => Math.min(2.5, Math.max(0.1, value))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Put hubs near the center, then choose the nearest free place to the neighbors
// already placed. A staggered grid reserves space for the label under every icon.
function layout(items: Item[], edges: Link[], aspect: number) {
  const adj = new Map(items.map((item) => [item.id, new Set<string>()]))
  for (const { from, to } of edges) {
    adj.get(from)?.add(to)
    adj.get(to)?.add(from)
  }
  const positions = new Map<string, Point>()
  const slots: Point[] = []
  const radius = Math.ceil(Math.sqrt(items.length))
  const score = (p: Point) => Math.hypot(p.x / aspect, p.y)
  for (let i = -radius; i <= radius; i++) {
    for (let j = -radius; j <= radius; j++) slots.push({ x: (j + (i % 2) / 2) * 168, y: i * 113 })
  }
  slots.sort((a, b) => score(a) - score(b))
  slots.length = items.length
  const unplaced = new Set(adj.keys())
  while (unplaced.size) {
    let best = -1,
      next = ''
    for (const id of unplaced) {
      const links = adj.get(id)!
      const weight = links.size + Array.from(links).filter((n) => positions.has(n)).length * 2
      if (weight > best) {
        best = weight
        next = id
      }
    }
    const anchors = Array.from(adj.get(next)!).flatMap((id) =>
      positions.has(id) ? [positions.get(id)!] : [],
    )
    let min = Infinity,
      chosen = 0
    slots.forEach((point, index) => {
      const cost = anchors.reduce((sum, neighbor) => sum + distance(point, neighbor), score(point) * 0.15)
      if (cost < min) {
        min = cost
        chosen = index
      }
    })
    positions.set(next, slots.splice(chosen, 1)[0])
    unplaced.delete(next)
  }
  return { positions, adj }
}

function graphPath(a: Point, b: Point) {
  const len = distance(a, b) || 1
  const dx = (b.x - a.x) / len,
    dy = (b.y - a.y) / len
  const bend = len > 265 ? 65 : 0
  const midX = (a.x + b.x) / 2 - dy * bend,
    midY = (a.y + b.y) / 2 + dx * bend
  return (
    'M' +
    (a.x + 21 * dx) +
    ' ' +
    (a.y + 21 * dy) +
    ' Q' +
    midX +
    ' ' +
    midY +
    ' ' +
    (b.x - 24 * dx) +
    ' ' +
    (b.y - 24 * dy)
  )
}

function zoomAround(old: View, center: Point, factor: number) {
  const scale = clampZoom(old.scale * factor)
  return {
    scale,
    x: center.x + ((old.x - center.x) * scale) / old.scale,
    y: center.y + ((old.y - center.y) * scale) / old.scale,
  }
}

export function Knowledge({ project, selected, onSelect, onOpen, onAdd, onLink }: Props) {
  const canvas = useRef<HTMLDivElement>(null)
  const nodes = useRef(new Map<string, HTMLButtonElement>())
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const [hover, setHover] = useState('')
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<Kind[]>([])
  const [neighborhood, setNeighborhood] = useState('')
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [camera, setCamera] = useState<View>({ scale: 1, x: 0, y: 0 })

  const all = useMemo(() => {
    const ids = new Set(project.links.flatMap((link) => [link.from, link.to]))
    return project.items.filter((item) => item.kind !== 'Section' || ids.has(item.id))
  }, [project])
  const { visible, edges, adj, positions } = useMemo(() => {
    const term = query.trim().toLowerCase()
    const inScope = new Set([neighborhood])
    for (const edge of project.links) {
      if (edge.to === neighborhood) inScope.add(edge.from)
      if (edge.from === neighborhood) inScope.add(edge.to)
    }
    const visible = all.filter(
      (item) =>
        !hidden.includes(item.kind) &&
        (!neighborhood || inScope.has(item.id)) &&
        (!term || searchable(item).includes(term)),
    )
    const ids = new Set(visible.map((item) => item.id))
    const edges = project.links.filter((e) => ids.has(e.from) && ids.has(e.to))
    const aspect = Math.max(0.75, Math.min(2.5, size.width / (size.height || 1)))
    return { visible, edges, ...layout(visible, edges, aspect) }
  }, [all, project, query, hidden, neighborhood, size])
  const active = positions.has(selected) ? selected : positions.keys().next().value
  const chosen = visible.find((item) => item.id === active)
  const lit = hover || neighborhood || active
  const focal = visible.find((item) => item.id === neighborhood)
  const relations = new Map<string, string>()
  if (focal) {
    for (const edge of edges) {
      if (edge.from === focal.id) relations.set(edge.to, edge.label)
      if (edge.to === focal.id) relations.set(edge.from, inverses[edge.label] || 'Linked to')
    }
  }
  const hasFilters = !!(hidden.length || query || neighborhood)

  const fit = useMemo(() => {
    if (!positions.size || !size.width || !size.height) return { scale: 1, x: 0, y: 0 }
    const coords = Array.from(positions.values())
    const xs = coords.map((p) => p.x),
      ys = coords.map((p) => p.y)
    const left = Math.min(...xs) - 87,
      right = Math.max(...xs) + 87
    const top = Math.min(...ys) - 39,
      bottom = Math.max(...ys) + 81
    const scale = clampZoom(
      Math.min(1.15, (size.width - 22) / (right - left), (size.height - 20) / (bottom - top)),
    )
    return {
      scale,
      x: (size.width - scale * (left + right)) / 2,
      y: (size.height - scale * (top + bottom)) / 2,
    }
  }, [positions, size])
  useLayoutEffect(() => {
    const div = canvas.current!
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    )
    observer.observe(div)
    function wheel(event: WheelEvent) {
      event.preventDefault()
      const rect = div.getBoundingClientRect()
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      if (event.ctrlKey || event.metaKey) {
        setCamera((prev) => zoomAround(prev, point, Math.exp(-event.deltaY * 0.008)))
      } else {
        setCamera((prev) => ({
          ...prev,
          x: prev.x - (event.shiftKey ? event.deltaY : event.deltaX),
          y: prev.y - (event.shiftKey ? 0 : event.deltaY),
        }))
      }
    }
    div.addEventListener('wheel', wheel, { passive: false })
    return () => {
      div.removeEventListener('wheel', wheel)
      observer.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    // On small displays begin at a readable scale. Fit still shows the whole map.
    const point = active && positions.get(active)
    if (point && fit.scale < 0.82) {
      setCamera({ x: size.width / 2 - point.x * 0.85, y: size.height / 2 - point.y * 0.85, scale: 0.85 })
    } else setCamera(fit)
    setHover('')
  }, [fit])
  useEffect(() => {
    if (active && active !== selected) onSelect(active)
  }, [active, selected, onSelect])
  const clear = () => {
    setQuery('')
    setHidden([])
    setNeighborhood('')
  }
  const zoom = (factor: number) =>
    setCamera((prev) => zoomAround(prev, { x: size.width / 2, y: size.height / 2 }, factor))
  function startMove(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as Element).closest('button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, dx: event.clientX - camera.x, dy: event.clientY - camera.y }
    setPanning(true)
    setHover('')
    event.currentTarget.focus({ preventScroll: true })
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === drag.current?.id) {
      const { dx, dy } = drag.current
      setCamera({ scale: camera.scale, x: event.clientX - dx, y: event.clientY - dy })
    }
  }
  function arrow(event: KeyboardEvent) {
    if (
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented ||
      !active
    )
      return
    const targetElement = event.target as HTMLElement
    if(targetElement.closest('.desktop') && !targetElement.closest('.kg-root')) return
    if (
      document.querySelector('[role=dialog],dialog[open],.desktop.overlay-open') ||
      targetElement.closest('input,textarea,select,[contenteditable=true]')
    )
      return
    if (event.key === 'Enter') {
      if (targetElement.closest('button:not(.kg-point),a')) return
      event.preventDefault()
      onOpen(active)
      return
    }
    if (event.key === '0') {
      event.preventDefault()
      setCamera(fit)
      return
    }
    if (['=', '+', '-'].includes(event.key)) {
      event.preventDefault()
      zoom(event.key === '-' ? 0.8 : 1.25)
      return
    }
    const direction: Record<string, number[]> = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const dir = direction[event.key]
    if (!dir) return
    event.preventDefault()
    const origin = positions.get(active)!
    let best = Infinity,
      target = active
    for (const [id, point] of positions) {
      const dx = point.x - origin.x,
        dy = point.y - origin.y
      const forward = dx * dir[0] + dy * dir[1],
        side = Math.abs(dx * dir[1] - dy * dir[0])
      if (forward <= 1) continue
      const score = forward + side * 1.65 + (adj.get(active)?.has(id) ? 0 : 25)
      if (score < best) {
        best = score
        target = id
      }
    }
    const point = positions.get(target)!
    const x = point.x * camera.scale + camera.x,
      y = point.y * camera.scale + camera.y
    if (x < 75 || x > size.width - 75 || y < 28 || y > size.height - 65) {
      setCamera({
        scale: camera.scale,
        x: size.width / 2 - point.x * camera.scale,
        y: size.height / 2 - point.y * camera.scale,
      })
    }
    setHover('')
    onSelect(target)
    nodes.current.get(target)?.focus({ preventScroll: true })
  }
  useEffect(() => {
    window.addEventListener('keydown', arrow)
    return () => window.removeEventListener('keydown', arrow)
  })
  return (
    <div className="kg-root">
      <div className="kg-bar">
        <SearchBox
          name="Search knowledge"
          value={query}
          change={(value) => {
            setQuery(value)
            setNeighborhood('')
          }}
        />
        <button className="kg-action" onClick={() => onLink(active)} disabled={!project.items.length}>
          <Link2 size={15} />
          Link items
        </button>
        <button className="kg-action kg-primary" onClick={onAdd}>
          <Plus size={16} />
          Add item
        </button>
      </div>
      <div className="kg-filters" aria-label="Filter by type">
        {kinds.map((kind) => {
          const total = all.filter((item) => item.kind === kind).length
          if (!total) return null
          return (
            <button
              key={kind}
              data-kind={kind}
              aria-pressed={!hidden.includes(kind)}
              onClick={() =>
                setHidden((old) => (old.includes(kind) ? old.filter((k) => k !== kind) : [...old, kind]))
              }
            >
              <span />
              {kind} <b>{total}</b>
            </button>
          )
        })}
        {hasFilters && (
          <button className="kg-clear" onClick={clear}>
            <X size={12} />
            Clear
          </button>
        )}
      </div>
      <div
        className={'kg-viewport' + (panning ? ' kg-panning' : '')}
        ref={canvas}
        style={{
          backgroundPosition: camera.x + 'px ' + camera.y + 'px',
          backgroundSize: Math.max(14, camera.scale * 24) + 'px ' + Math.max(14, camera.scale * 24) + 'px',
        }}
        role="group"
        aria-label="Knowledge graph. Arrow keys move between items. Enter opens an item."
        tabIndex={-1}
        onPointerDown={startMove}
        onPointerMove={move}
        onLostPointerCapture={() => {
          drag.current = null
          setPanning(false)
        }}
      >
        {!visible.length && (
          <div className="kg-empty">
            <Network size={28} />
            <strong>{all.length ? 'No matching items' : 'Add your first knowledge item'}</strong>
            {all.length ? (
              <button className="kg-action" onClick={clear}>
                Show all items
              </button>
            ) : (
              <p>Connect a finding, dataset or reference to a project section.</p>
            )}
          </div>
        )}
        <div
          className="kg-world"
          style={{
            transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')',
          }}
        >
          <svg className="kg-lines" aria-hidden="true">
            <defs>
              <marker
                id="kg-arrow"
                viewBox="0 0 8 8"
                refX="8"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0 0L8 4 0 8Z" fill="context-stroke" />
              </marker>
            </defs>
            {edges.map((edge) => {
              const from = positions.get(edge.from)!,
                to = positions.get(edge.to)!
              const hit = lit === edge.from || lit === edge.to
              return (
                <path
                  className={hit ? 'kg-direct' : ''}
                  d={graphPath(from, to)}
                  markerEnd="url(#kg-arrow)"
                  key={edge.id}
                >
                  <title>
                    {edge.label}
                    {edge.locator ? ' · ' + edge.locator : ''}
                  </title>
                </path>
              )
            })}
          </svg>
          {visible.map((item) => {
            const point = positions.get(item.id)!,
              Icon = icons[item.kind]
            const dim = hover && hover !== item.id && !adj.get(hover)?.has(item.id)
            const relation = relations.get(item.id)
            return (
              <button
                className={'kg-point' + (dim ? ' kg-dim' : '')}
                key={item.id}
                ref={(node) => {
                  if (node) nodes.current.set(item.id, node)
                  else nodes.current.delete(item.id)
                }}
                style={{ left: point.x, top: point.y }}
                data-id={item.id}
                data-kind={item.kind}
                tabIndex={active === item.id ? 0 : -1}
                aria-current={active === item.id ? 'true' : undefined}
                title={
                  item.kind +
                  ' · ' +
                  item.title +
                  (relation && focal ? '\n' + focal.title + ' ' + relation + ' ' + item.title : '')
                }
                aria-label={item.kind + ' · ' + item.title}
                onMouseEnter={() => setHover(item.id)}
                onMouseLeave={() => setHover('')}
                onClick={() => {
                  setHover('')
                  onSelect(item.id)
                  onOpen(item.id)
                }}
              >
                <i>
                  <Icon size={20} aria-hidden />
                </i>
                <span>{item.title}</span>
                {relation && <small>{relation}</small>}
                {item === focal && <small>Focus</small>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="kg-foot">
        {chosen && (
          <div className="kg-selection" data-kind={chosen.kind}>
            <button
              className="kg-caption"
              onClick={() => onOpen(chosen.id)}
              aria-label={'Open ' + chosen.title}
              title={'Open ' + chosen.title}
            >
              {chosen.kind} · {chosen.title}
            </button>
            <button
              className="kg-near"
              aria-pressed={!!neighborhood}
              title={neighborhood ? 'Show the full graph' : 'Show this item and its direct connections'}
              onClick={() => setNeighborhood(neighborhood ? '' : chosen.id)}
            >
              <Focus size={14} />
              {neighborhood ? 'Show all' : plural(adj.get(chosen.id)?.size || 0, 'neighbor')}
            </button>
          </div>
        )}
        <div className="kg-zoom">
          <button aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoom(0.8)}>
            <Minus size={16} />
          </button>
          <button title="Actual size" onClick={() => zoom(1 / camera.scale)}>
            {Math.round(camera.scale * 100)}%
          </button>
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.25)}>
            <Plus size={16} />
          </button>
          <button aria-label="Fit graph" title="Fit graph (0)" onClick={() => setCamera(fit)}>
            <Maximize size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

type Usage = { item: Item; link: Link }
const groups = ['Sections', 'Knowledge', 'Citations'] as const
type UsageGroup = (typeof groups)[number] | 'Links'
const distinct = (all: Usage[]) => new Set(all.map(({ item }) => item.id)).size
const plural = (count: number, name: string) => count + ' ' + name + (count === 1 ? '' : 's')

export function References({ project, onOpen, onAdd, onLink, onSelect, selected }: Props) {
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
      if (sort === 'year')
        return (parseInt(b.ref.year || '') || 0) - (parseInt(a.ref.year || '') || 0) || title
      if (sort === 'updated') return b.ref.updated.localeCompare(a.ref.updated) || title
      return b.byGroup.Citations.length - a.byGroup.Citations.length || title
    })

  function showItem(id: string, referenceId = id) {
    onOpen(id)
    onSelect(referenceId)
  }
  function toggle(id: string, group: UsageGroup) {
    onSelect(id)
    setOpen(open?.id === id && open.group === group ? null : { id, group })
  }

  return (
    <div className="kg-root kg-library">
      <div className="kg-bar">
        <SearchBox name="Search references" value={query} change={setQuery} />
        <select aria-label="Sort references" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="usage">Most citations</option>
          <option value="title">Title A–Z</option>
          <option value="year">Newest year</option>
          <option value="updated">Recently edited</option>
        </select>
        <button className="kg-action kg-primary" onClick={onAdd}>
          <Plus size={16} />
          Add reference
        </button>
      </div>
      <div className="kg-scroll">
        {!filtered.length ? (
          <div className="kg-empty">
            <BookOpen size={28} />
            <strong>{sources.length ? 'No matching references' : 'Your reference library is empty'}</strong>
            {sources.length ? (
              <button className="kg-action" onClick={() => setQuery('')}>
                Clear search
              </button>
            ) : (
              <p>Add a source and link it to a section or a specific finding.</p>
            )}
          </div>
        ) : (
          <div className="kg-table">
            <div className="kg-ref-grid kg-headers">
              <span>{plural(filtered.length, 'reference')}</span>
              {groups.map((name) => (
                <span key={name}>{name}</span>
              ))}
              <span />
            </div>
            {filtered.map(({ ref, byGroup }) => {
              const expanded = open?.id === ref.id
              const source = sourceUrl(ref.url)
              return (
                <article
                  className="kg-ref-row"
                  key={ref.id}
                  data-id={ref.id}
                  aria-current={selected === ref.id ? 'true' : undefined}
                >
                  <div className="kg-ref-grid">
                    <div className="kg-description">
                      <button
                        className="kg-book"
                        onClick={() => toggle(ref.id, 'Links')}
                        aria-label={'Show usage for ' + ref.title}
                        title={'Show usage for ' + ref.title}
                        aria-expanded={expanded}
                      >
                        <BookOpen size={18} />
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                      <div>
                        <button className="kg-ref-title" onClick={() => showItem(ref.id)}>
                          {ref.title}
                        </button>
                        {(ref.citation || ref.year) && (
                          <p>{[ref.citation, ref.year].filter(Boolean).join(' · ')}</p>
                        )}
                        {source && (
                          <a className="kg-url" href={source} target="_blank" rel="noopener noreferrer">
                            Open source <ArrowUpRight size={13} />
                          </a>
                        )}
                      </div>
                    </div>
                    {groups.map((group) => {
                      const count =
                        group === 'Citations' ? byGroup.Citations.length : distinct(byGroup[group])
                      const name =
                        group === 'Knowledge' ? 'item' : group === 'Sections' ? 'section' : 'citation'
                      return (
                        <button
                          key={group}
                          className="kg-count"
                          aria-expanded={expanded && open.group === group}
                          aria-label={
                            ref.title + ' · ' + plural(count, group === 'Knowledge' ? 'knowledge item' : name)
                          }
                          onClick={() => toggle(ref.id, group)}
                        >
                          <strong>{count}</strong>
                          <span>
                            {name}
                            {count === 1 ? '' : 's'}
                          </span>
                        </button>
                      )
                    })}
                    <button
                      title="Link reference"
                      className="kg-link-ref"
                      aria-label={'Link ' + ref.title}
                      onClick={() => {
                        onSelect(ref.id)
                        onLink(ref.id)
                      }}
                    >
                      <Link2 size={16} />
                    </button>
                  </div>
                  {expanded && (
                    <div className="kg-usage">
                      <div className="kg-usage-head">
                        <b>
                          {
                            {
                              Sections: 'Citing sections',
                              Knowledge: 'Citing knowledge items',
                              Citations: 'Citation locations',
                              Links: 'All project links',
                            }[open.group]
                          }
                        </b>
                        <button aria-label="Close usage" title="Close usage" onClick={() => setOpen(null)}>
                          <X size={15} />
                        </button>
                      </div>
                      {byGroup[open.group].length === 0 && (
                        <p>
                          No links in this group.{' '}
                          <button onClick={() => onLink(ref.id)}>Link reference</button>
                        </p>
                      )}
                      {byGroup[open.group].map(({ link, item }) => {
                        const Icon = icons[item.kind]
                        const sourceFirst = link.from === ref.id
                        return (
                          <button
                            key={link.id}
                            className="kg-usage-row"
                            data-kind={item.kind}
                            onClick={() => showItem(item.id, ref.id)}
                          >
                            <Icon size={16} />
                            <span>
                              <b>{item.title}</b>
                              <small>
                                {item.kind} ·{' '}
                                {sourceFirst
                                  ? 'Source ' + link.label.toLowerCase() + ' this item'
                                  : link.label + ' this source'}
                              </small>
                            </span>
                            {link.locator && <span className="kg-locator">{link.locator}</span>}
                            <ChevronRight size={15} />
                          </button>
                        )
                      })}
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
