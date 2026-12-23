import { RichText } from './RichText'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MapTools } from './MapTools'
import { useMapCamera } from './mapCamera'
import { milliseconds } from './motion'
import { graphLayout, connections, knowledgeLinks } from './graphGeometry'
import { ArrowUpRight, ArrowDownLeft, ChevronDown, Focus, Link2, Network, Plus, X } from 'lucide-react'
import { kinds, type Item, type Kind, type Link } from './model'
import { icons, plural, searchable, SearchBox, type ResearchViewProps } from './ResearchView'
import './graph.css'

function names(items: Item[]) {
  // Retain distinct destinations for identically named entries. Number them
  // before filtering so an item keeps the same name when the scope changes.
  const key = (item: Item) => item.kind + ' · ' + item.title
  const totals = new Map<string, number>(),
    seen = new Map<string, number>()
  for (const item of items) totals.set(key(item), (totals.get(key(item)) || 0) + 1)
  return new Map(
    items.map((item) => {
      const label = key(item),
        ordinal = (seen.get(label) ?? 0) + 1
      seen.set(label, ordinal)
      const suffix = totals.get(label)! > 1 ? ' (' + ordinal + ' of ' + totals.get(label) + ')' : ''
      return [item.id, { label: label + suffix, title: item.title + suffix }]
    }),
  )
}

const clampZoom = (value: number) => Math.min(2.5, Math.max(0.1, value))
export function Knowledge({ project, selected, onSelect, onOpen, onAdd, onLink }: ResearchViewProps) {
  const { viewport, world, current, scale, place, zoom, pan } = useMapCamera(2.5)
  const nodes = useRef(new Map<string, HTMLButtonElement>())
  const [hover, setHover] = useState('')
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<Kind[]>([])
  const [neighborhood, setNeighborhood] = useState('')
  const [size, setSize] = useState({ width: 0, height: 0 })
  const previous = useRef('')
  const links = useMemo(() => knowledgeLinks(project), [project])
  const all = useMemo(() => {
    const ids = new Set(links.flatMap((link) => [link.from, link.to]))
    return project.items.filter((item) => item.kind !== 'Section' || ids.has(item.id))
  }, [project, links])
  const { visible, edges, adj, positions, totalMatches } = useMemo(() => {
    const term = query.trim().toLowerCase()
    const inScope = new Set([neighborhood])
    for (const edge of links) {
      if (edge.to === neighborhood) inScope.add(edge.from)
      if (edge.from === neighborhood) inScope.add(edge.to)
    }
    const matches = all.filter(
      (item) => (!neighborhood || inScope.has(item.id)) && (!term || searchable(item).includes(term)),
    )
    const visible = matches.filter((item) => !hidden.includes(item.kind))
    const ids = new Set(visible.map((item) => item.id))
    const edges = links.filter((e) => ids.has(e.from) && ids.has(e.to))
    const aspect = Math.max(0.75, Math.min(2.5, size.width / (size.height || 1)))
    return { visible, edges, totalMatches: matches.length, ...graphLayout(visible, edges, aspect) }
  }, [all, links, query, hidden, neighborhood, size])
  const active = positions.has(selected) ? selected : positions.keys().next().value
  const chosen = visible.find((item) => item.id === active)

  // Measure the shell first. The initial viewport has no dimensions, so
  // drawing and routing that provisional graph would be thrown away before
  // the first paint. Keep the footer present so its height is accounted for.
  const measured = size.width > 0 && size.height > 0
  const paths = useMemo(
    () => (measured ? connections(visible, edges, positions) : []),
    [measured, visible, edges, positions],
  )
  const captions = useMemo(() => names(all), [all])
  const byId = useMemo(() => new Map(all.map((item) => [item.id, item])), [all])
  const focus = neighborhood && byId.has(neighborhood) ? neighborhood : active
  const focal = focus ? byId.get(focus) : undefined
  const direct = useMemo(
    () => links.filter((l) => l.to === focus || l.from === focus),
    [links, focus],
  )
  const relatives = useMemo(() => {
    const related = new Map<string, Link[]>()
    for (const edge of direct) {
      const other = edge.from === focus ? edge.to : edge.from
      if (!related.has(other)) related.set(other, [])
      related.get(other)!.push(edge)
    }
    return related
  }, [direct, focus])
  const shown = direct.filter((link) => positions.has(link.to) && positions.has(link.from)).length
  const hasFilters = !!(hidden.length || query)
  const status =
    direct.length === 0
      ? 'No recorded links'
      : shown === direct.length
        ? plural(shown, 'link')
        : shown + ' of ' + direct.length + ' links shown'
  const describe = (edge: Link) =>
    captions.get(edge.from)?.label +
    ' → ' +
    edge.label +
    ' → ' +
    captions.get(edge.to)?.label +
    (edge.locator ? ' · ' + edge.locator : '')
  const fit = useMemo(() => {
    if (!positions.size || !size.width || !size.height) return { scale: 1, x: 0, y: 0 }
    const coords = Array.from(positions.values())
    const xs = coords.map((p) => p.x),
      ys = coords.map((p) => p.y)
    const left = Math.min(...xs) - 87,
      right = Math.max(...xs) + 87
    const top = Math.min(...ys) - 39,
      bottom = Math.max(...ys) + 81
    const scale = clampZoom(Math.min(1.15, (size.width - 22) / (right - left), (size.height - 20) / (bottom - top)))
    return {
      scale,
      x: (size.width - scale * (left + right)) / 2,
      y: (size.height - scale * (top + bottom)) / 2,
    }
  }, [positions, size])

  useLayoutEffect(() => {
    const el = viewport.current!
    const diagram = world.current!
    const read = () =>
      setSize((old) =>
        old.width === el.clientWidth && old.height === el.clientHeight
          ? old
          : { width: el.clientWidth, height: el.clientHeight },
      )
    read()
    // Prime the icon layers only for the first paint. Releasing them
    // during the first few frames incurs the same costly raster twice.
    const duration = milliseconds(getComputedStyle(el).getPropertyValue('--lp-panel'))
    diagram.dataset.preparing = ''
    const initial = setTimeout(() => delete diagram.dataset.preparing, duration)
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => {
      clearTimeout(initial)
      observer.disconnect()
    }
  }, [viewport, world])

  useLayoutEffect(() => {
    // A project save replaces the document object, including all links. Keep
    // the camera if its actual geometry did not change.
    const key = JSON.stringify([size.width, size.height, ...positions])
    if (previous.current === key || !size.width || !size.height) return
    previous.current = key
    const point = active && positions.get(active)
    if (point && fit.scale < 0.82)
      place({ x: size.width / 2 - point.x * 0.85, y: size.height / 2 - point.y * 0.85, scale: 0.85 })
    else place(fit)
    setHover('')
  }, [positions, size, fit, active, place])
  useEffect(() => {
    if (active && active !== selected) onSelect(active)
  }, [active, selected, onSelect])
  function clear() {
    setQuery('')
    setHidden([])
    setNeighborhood('')
    viewport.current?.focus({ preventScroll: true })
  }
  function selectNode(id: string, keyboard = false) {
    const point = positions.get(id)
    if (!point) return
    const cam = current.current
    const x = point.x * cam.scale + cam.x,
      y = point.y * cam.scale + cam.y
    const margin = Math.min(80 * cam.scale, size.width / 2)
    if (x < margin || x > size.width - margin || y < 30 * cam.scale || y > size.height - 68 * cam.scale)
      place(
        {
          x: size.width / 2 - point.x * cam.scale,
          y: size.height / 2 - (point.y + 15) * cam.scale,
          scale: cam.scale,
        },
        true,
      )
    setHover('')
    onSelect(id)
    if (keyboard) nodes.current.get(id)?.focus({ preventScroll: true })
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
    if (!targetElement.closest('.kg-graph') || targetElement.closest('.kg-relations,.kg-bar,.kg-filters')) return
    if (
      document.querySelector('[role=dialog],dialog[open],.desktop.overlay-open') ||
      targetElement.closest('input,textarea,select,[contenteditable=true]')
    )
      return
    if (event.key === 'Enter') {
      if (targetElement.closest('button:not(.kg-point),a')) return
      event.preventDefault()
      if (!event.repeat) onOpen(active)
      return
    }
    if (event.key === '0') {
      event.preventDefault()
      place(fit, true)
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
    selectNode(target, true)
  }
  useEffect(() => {
    window.addEventListener('keydown', arrow)
    return () => window.removeEventListener('keydown', arrow)
  })
  const Choice = chosen && icons[chosen.kind]
  const header = [plural(visible.length, 'item'), plural(edges.length, 'link')].join(' · ')
  return (
    <div className="kg-root kg-graph" data-map tabIndex={-1}>
      <div className="kg-bar">
        <div className="kg-heading">
          <small role="status">{header}</small>
          <h1>Knowledge graph</h1>
        </div>
        <SearchBox
          name="Search knowledge"
          value={query}
          change={(value) => {
            setQuery(value)
            setNeighborhood('')
          }}
        />
        <button className="ws-btn quiet" onClick={() => onLink(active)} disabled={!project.items.length}>
          <Link2 size={16} /> Link items
        </button>
        <button className="ws-btn" onClick={onAdd}>
          <Plus size={16} /> Add item
        </button>
      </div>
      {(all.length > 0 || hasFilters) && (
        <div className="kg-type-strip">
          <div className="kg-filters" role="group" aria-label="Filter by type">
            {kinds.map((kind) => {
              const total = all.filter((item) => item.kind === kind).length
              if (!total) return null
              const Icon = icons[kind]
              return (
                <button
                  key={kind}
                  data-kind={kind}
                  aria-pressed={!hidden.includes(kind)}
                  title={(hidden.includes(kind) ? 'Show ' : 'Hide ') + kind}
                  onClick={() => {
                    setHidden((old) => (old.includes(kind) ? old.filter((k) => k !== kind) : [...old, kind]))
                    if (!hidden.includes(kind) && focal?.kind === kind) setNeighborhood('')
                  }}
                >
                  <Icon size={15} />
                  {kind} <b>{total}</b>
                </button>
              )
            })}
          </div>
          {hasFilters && (
            <button className="ws-btn quiet compact kg-clear" onClick={clear}>
              <X size={14} /> Reset filters
            </button>
          )}
        </div>
      )}
      <div className="kg-body">
        <div
          className="kg-viewport map-viewport"
          ref={viewport}
          {...pan}
          role="region"
          tabIndex={-1}
          aria-label="Knowledge graph. Arrow keys move between items. Enter opens an item. Arrows show recorded links. Proximity does not establish support."
        >
          {!visible.length && (
            <div className="kg-empty">
              <Network size={28} />
              <strong>
                {!all.length
                  ? 'Add your first knowledge item'
                  : totalMatches && hidden.length
                    ? 'All matching types are hidden'
                    : 'No matching items'}
              </strong>
              {all.length ? (
                <button className="ws-btn" onClick={clear}>
                  Show all items
                </button>
              ) : (
                <p>Connect a finding, dataset or reference to a project section.</p>
              )}
            </div>
          )}
          <div className="kg-world map-world" ref={world}>
            <svg className="kg-lines" aria-hidden="true">
              {paths.map(({ link, arrow, path, label }) => {
                const lit = focus === link.from || focus === link.to
                const over = hover === link.from || hover === link.to
                return (
                  <g
                    key={link.id}
                    data-edge={link.id}
                    data-from={link.from}
                    data-to={link.to}
                    className={lit ? 'kg-direct' : over ? 'kg-over' : undefined}
                  >
                    <title>{describe(link)}</title>
                    <path d={path} className="kg-route" vectorEffect="non-scaling-stroke" />
                    <path
                      className="kg-arrow"
                      d="M-7 -4L0 0L-7 4"
                      transform={'translate(' + arrow.x + ' ' + arrow.y + ') rotate(' + arrow.angle + ')'}
                      vectorEffect="non-scaling-stroke"
                    />
                    {lit && label && (
                      <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central">
                        {link.label}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>
            {measured &&
              visible.map((item) => {
                const point = positions.get(item.id)!,
                  Icon = icons[item.kind]
                const dim = focus && focus !== item.id && !adj.get(focus)?.has(item.id) && item.id !== active
                const caption = captions.get(item.id)!
                const related = focus === item.id ? direct : (relatives.get(item.id) ?? [])
                const summary =
                  related.length > 3
                    ? plural(related.length, 'connection') + '. Use Direct links to read each relationship.'
                    : related.map(describe).join('. ')
                return (
                  <button
                    key={item.id}
                    className={'kg-point' + (dim ? ' kg-dim' : '')}
                    ref={(node) => {
                      if (node) nodes.current.set(item.id, node)
                      else nodes.current.delete(item.id)
                    }}
                    style={{ left: point.x, top: point.y }}
                    data-id={item.id}
                    data-kind={item.kind}
                    aria-current={active === item.id ? 'true' : undefined}
                    tabIndex={active === item.id ? 0 : -1}
                    title={[caption.label, summary].filter(Boolean).join('\n')}
                    aria-label={caption.label}
                    aria-description={summary || undefined}
                    onMouseEnter={() => setHover(item.id)}
                    onMouseLeave={() => setHover('')}
                    onClick={() => {
                      setHover('')
                      onSelect(item.id)
                      onOpen(item.id)
                    }}
                  >
                    <i>
                      <Icon size={18} />
                    </i>
                    <span>
                      <RichText compact>{caption.title}</RichText>
                    </span>
                  </button>
                )
              })}
          </div>
        </div>
        {neighborhood && focal && (
          <aside aria-label="Direct links" className="kg-relations ws-panel">
            <div className="kg-relations-head">
              <div>
                <small>{status}</small>
                <h2>
                  <RichText compact>{captions.get(focal.id)?.label ?? ''}</RichText>
                </h2>
              </div>
              <button
                className="ws-icon"
                aria-label="Close direct links"
                onClick={() => {
                  setNeighborhood('')
                  viewport.current?.focus({ preventScroll: true })
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div className="kg-records">
              {direct.length === 0 && (
                <p>No direct links are recorded for this item. Nearby items may be unrelated.</p>
              )}
              {direct.map((link) => {
                const incoming = link.to === focal.id
                const other = byId.get(incoming ? link.from : link.to)
                if (!other) return null
                const Arrow = incoming ? ArrowDownLeft : ArrowUpRight
                return (
                  <button
                    key={link.id}
                    className="kg-relation"
                    data-link={link.id}
                    aria-description={describe(link)}
                    onClick={() => {
                      onOpen(other.id)
                      if (active) onSelect(active)
                    }}
                  >
                    <Arrow size={16} />
                    <span>
                      <small>
                        {incoming ? 'Incoming' : 'Outgoing'} · {link.label}
                      </small>
                      <strong>
                        <RichText compact>{captions.get(other.id)?.label ?? ''}</RichText>
                      </strong>
                      {link.locator && <small>{link.locator}</small>}
                      {!positions.has(other.id) && <small>Hidden by filters</small>}
                    </span>
                  </button>
                )
              })}
            </div>
          </aside>
        )}
      </div>
      {chosen && Choice && (
        <div className="kg-foot map-footer">
          <label className="kg-caption map-path" data-kind={chosen.kind} title={captions.get(chosen.id)?.label}>
            <Choice />
            <div>
              <small>
                {chosen.kind} ·{' '}
                {chosen.id === focus
                  ? status
                  : plural(links.filter((l) => l.to === chosen.id || l.from === chosen.id).length, 'link')}
              </small>
              <strong>
                <RichText compact>{captions.get(chosen.id)?.title ?? ''}</RichText>
              </strong>
            </div>
            <ChevronDown />
            <select
              aria-label={'Select graph item · ' + captions.get(chosen.id)?.label}
              value={chosen.id}
              onChange={(event) => selectNode(event.target.value)}
            >
              {visible.map((item) => (
                <option key={item.id} value={item.id}>
                  {captions.get(item.id)?.label}
                </option>
              ))}
            </select>
          </label>
          <div className="map-actions">
            <button
              className="ws-btn quiet kg-near"
              aria-pressed={!!neighborhood}
              title={neighborhood ? 'Show the full graph' : 'Show the selected item and its direct connections'}
              onClick={() => setNeighborhood(neighborhood ? '' : chosen.id)}
            >
              <Focus size={16} /> Direct links
            </button>
            <button
              className="ws-btn quiet map-open"
              aria-label={'Open ' + captions.get(chosen.id)?.label}
              onClick={() => onOpen(chosen.id)}
            >
              Open <ArrowUpRight size={16} />
            </button>
          </div>
          <MapTools name="graph" fit={() => place(fit, true)} zoom={zoom} scale={scale} />
        </div>
      )}
    </div>
  )
}
