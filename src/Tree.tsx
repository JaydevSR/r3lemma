import { RichText } from './RichText'
import { useState, useLayoutEffect, useRef, useMemo, useEffect } from 'react'
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Plus,
  ArrowUpRight,
  ListTodo,
  MessagesSquare,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Layers3,
} from 'lucide-react'
import type { Item, Status } from './model'
import { useMapCamera, zoomAt } from './mapCamera'
import { MapTools } from './MapTools'
import './tree.css'

const box = 192,
  height = 101,
  dx = 214,
  dy = 172
const statusIcons: Record<Status, typeof Circle> = {
  Complete: CircleCheck,
  Open: Circle,
  'In progress': CircleDot,
  'In review': CircleDashed,
}
type TreeItem = Pick<Item, 'id' | 'kind' | 'title' | 'parentId' | 'objective' | 'status' | 'tasks' | 'comments'>
type Point = { item: TreeItem; x: number; y: number }
function arrange(items: TreeItem[], closed: Set<string>) {
  const sections = items.filter((i) => i.kind === 'Section'),
    children = new Map<string, TreeItem[]>()
  const root = sections.find((i) => !i.parentId)!
  for (const s of sections) if (s.parentId) children.set(s.parentId, [...(children.get(s.parentId) || []), s])
  const nodes = new Map<string, Point>(),
    edges: [Point, Point][] = []
  let cursor = 0,
    bottom = 0
  function visit(item: TreeItem, level: number): Point {
    const nested = closed.has(item.id) ? [] : (children.get(item.id) || []).map((n) => visit(n, level + 1))
    const x = nested.length ? (nested[0].x + nested[nested.length - 1].x) / 2 : cursor++ * dx
    const node = { item, x: x, y: level * dy }
    nodes.set(item.id, node)
    bottom = Math.max(bottom, node.y + height)
    for (const n of nested) edges.push([node, n])
    return node
  }
  visit(root, 0)
  return { nodes, edges, w: Math.max((cursor - 1) * dx + box, box + 56), h: bottom, children, root, sections }
}
type Props = {
  project: { items: TreeItem[] }
  selected: string
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onAdd?: (id: string) => void
  onSectionMenu?: (event: React.MouseEvent, id: string) => void
  blocked: boolean
}
export function Tree({ project, selected, onSelect, onOpen, onAdd, onSectionMenu, blocked }: Props) {
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const { nodes, edges, w, h, children, root, sections } = useMemo(
    () => arrange(project.items, closed),
    [project.items, closed],
  )
  const ref = useRef<HTMLDivElement>(null)
  const activeId = useRef(selected)
  const wasBlocked = useRef(blocked)
  useLayoutEffect(() => {
    activeId.current = selected
    if (
      wasBlocked.current &&
      !blocked &&
      document.activeElement === document.body &&
      !document.querySelector('[role=dialog],dialog[open]')
    )
      ref.current?.focus({ preventScroll: true })
    wasBlocked.current = blocked
  }, [selected, blocked])
  const { viewport, world, current, scale, place, pan } = useMapCamera(1.75)
  const lastChild = useRef(new Map<string, string>())
  const chosen = sections.find((s) => s.id === selected) ?? root
  const trail = useMemo(() => {
    const byId = new Map(sections.map((s) => [s.id, s]))
    const path = [chosen.title]
    let id = chosen.parentId
    while (id && byId.has(id)) {
      const parent = byId.get(id)!
      path.unshift(parent.title)
      id = parent.parentId
    }
    return path
  }, [chosen, sections])
  const order = useMemo(() => {
    const result: { item: TreeItem; level: number }[] = []
    function walk(item: TreeItem, level: number) {
      result.push({ item, level })
      children.get(item.id)?.forEach((child) => walk(child, level + 1))
    }
    walk(root, 0)
    return result
  }, [root, children])
  function zoom(factor: number) {
    const el = viewport.current!
    const point = nodes.get(chosen.id)
    const old = current.current
    const scale = Math.max(0.1, Math.min(1.75, old.scale * factor))
    const next = zoomAt(old, { x: el.clientWidth / 2, y: el.clientHeight / 2 }, scale)
    if (point) {
      // Keep at least the center of the active section reachable after button zoom.
      const x = (point.x + box / 2) * scale,
        y = (point.y + height / 2) * scale
      const mx = Math.min(el.clientWidth / 2, (point.item === root ? 120 : box / 2) * scale + 12)
      const my = Math.min(el.clientHeight / 2, (height / 2) * scale + 16)
      next.x = Math.min(el.clientWidth - mx - x, Math.max(mx - x, next.x))
      next.y = Math.min(el.clientHeight - my - y, Math.max(my - y, next.y))
    }
    place(next, true)
  }
  function fit(overview = true) {
    const el = viewport.current!
    const width = el.clientWidth
    const available = el.clientHeight
    const target = Math.min((width - 64) / w, (available - 64) / h, 1.15)
    const scale = Math.max(overview ? 0.1 : 0.68, target)
    const point = nodes.get(activeId.current) ?? nodes.get(root.id)!
    const center = scale > target ? point.x + box / 2 : (w === box + 56 ? box : w) / 2
    const y =
      scale > target && h * scale > available - 64
        ? Math.max(available - h * scale - 42, Math.min(20, available / 2 - (point.y + height / 2) * scale))
        : Math.max(16, (available - h * scale) / 2 - 12)
    place({ scale, x: width / 2 - center * scale, y }, overview)
  }
  useLayoutEffect(() => {
    const el = viewport.current!
    let size = ''
    const update = () => {
      const next = el.clientWidth + '/' + el.clientHeight
      if (next === size) return
      size = next
      fit(false)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    update()
    return () => observer.disconnect()
  }, [w, h, closed])
  useLayoutEffect(() => {
    const point = nodes.get(selected)
    if (!point) {
      let node = sections.find((s) => s.id === selected)
      if (!node) {
        onSelect(root.id)
        return
      }
      const next = new Set(closed)
      while (node?.parentId) {
        next.delete(node.parentId)
        node = sections.find((s) => s.id === node!.parentId)
      }
      setClosed(next)
      return
    }
    if (point.item.parentId) lastChild.current.set(point.item.parentId, selected)
    const el = viewport.current!
    const c = current.current
    const left = c.x + (point.x - (point.item === root ? 24 : 0)) * c.scale
    const top = c.y + point.y * c.scale
    const right = left + (point.item === root ? 240 : box) * c.scale
    const bottom = top + height * c.scale
    const dx = left < 16 ? 16 - left : Math.min(0, el.clientWidth - right - 16)
    const dy = top < 16 ? 16 - top : Math.min(0, el.clientHeight - bottom - 46)
    if (dx || dy) place({ ...c, x: c.x + dx, y: c.y + dy }, true)
  }, [selected, nodes, sections, closed])
  function toggle(id: string) {
    const next = new Set(closed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onSelect(id)
    setClosed(next)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        blocked ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        document.querySelector('[role=dialog],dialog[open]')
      )
        return
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return
      if (ref.current?.closest('.desktop') && !ref.current.contains(e.target as Node)) return
      const n = nodes.get(selected)?.item ?? root
      const siblings = children.get(n.parentId || '') || [],
        at = siblings.findIndex((i) => i.id === n.id)
      let dest: string | undefined
      switch (e.key) {
        case 'ArrowUp':
          dest = n.parentId
          break
        case 'ArrowDown': {
          const kids = children.get(n.id)
          dest = (kids?.find((child) => child.id === lastChild.current.get(n.id)) ?? kids?.[0])?.id
          break
        }
        case 'ArrowLeft':
          dest = siblings[at - 1]?.id
          break
        case 'ArrowRight':
          dest = siblings[at + 1]?.id
          break
        case 'Home':
          lastChild.current.clear()
          dest = root.id
          break
        case 'Enter':
          if ((e.target as HTMLElement)?.closest('button:not(.node-main)')) return
          onOpen(n.id)
          break
        case '0':
          fit()
          break
        case '+':
        case '=':
          zoom(1.2)
          break
        case '-':
          zoom(1 / 1.2)
          break
        default:
          return
      }
      e.preventDefault()
      if (dest && sections.some((n) => n.id === dest)) {
        onSelect(dest)
        ref.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const fold = closed.size > 0
  return (
    <div
      ref={ref}
      className="tree-map"
      tabIndex={0}
      role="region"
      data-map
      aria-label="Project tree. Use arrow keys to navigate, Enter to open."
    >
      <div className="map-viewport" ref={viewport} {...pan}>
        <div
          className="tree-space map-world"
          ref={world}
          data-overview={scale < 0.64}
          style={{ '--branch-target': Math.min(44, Math.max(20, 28 / scale)) + 'px' } as React.CSSProperties}
        >
          <svg width={w} height={h} className="branches" aria-hidden="true">
            {edges.map(([a, b]) => {
              const x = a.x + box / 2,
                y = a.y + height,
                ex = b.x + box / 2,
                ey = b.y
              return (
                <path
                  key={b.item.id}
                  data-parent={a.item.id}
                  data-child={b.item.id}
                  className={selected === b.item.id || selected === a.item.id ? 'lit' : ''}
                  d={`M${x} ${y} V${y + 51} H${ex} V${ey}`}
                />
              )
            })}
          </svg>
          {[...nodes.values()].map(({ x, y, item: n }) => {
            const isRoot = n === root,
              active = n.id === selected,
              kids = children.get(n.id)?.length || 0
            const Icon = statusIcons[n.status],
              mark = n.tasks.filter((t) => t.selected && !t.done).length
            const comments = n.comments.filter((c) => c.kind === 'instruction' && !c.resolved).length
            const feedback = comments === 1 ? '1 open instruction' : comments + ' open instructions'
            return (
              <div
                key={n.id}
                data-section-id={n.id}
                onContextMenu={blocked ? undefined : (event) => onSectionMenu?.(event, n.id)}
                style={{ transform: `translate(${x - (isRoot ? 24 : 0)}px,${y}px)` }}
                className={`tree-node ${isRoot ? 'tree-root' : ''} ${active ? 'chosen' : ''}`}
              >
                <button
                  className="node-main"
                  tabIndex={active ? 0 : -1}
                  aria-current={active ? 'true' : undefined}
                  title={n.title + ' — ' + n.objective}
                  onClick={() => {
                    onSelect(n.id)
                    onOpen(n.id)
                  }}
                >
                  <span className="tree-top">
                    <span className={'node-state state-' + statusesIndex(n.status)}>
                      <Icon size={13} />
                      {n.status}
                    </span>
                    {isRoot && <Layers3 size={14} />}
                  </span>
                  <strong>
                    <RichText compact>{n.title}</RichText>
                  </strong>
                  <span className="tree-foot">
                    {n.tasks.length > 0 ? (
                      <span>
                        <ListTodo size={13} />
                        {n.tasks.filter((t) => t.done).length}/{n.tasks.length}{' '}
                        {n.tasks.length === 1 ? 'task' : 'tasks'}
                      </span>
                    ) : kids ? (
                      <span>
                        {children.get(n.id)!.filter((child) => child.status === 'Complete').length}/{kids}{' '}
                        {kids === 1 ? 'section' : 'sections'}
                      </span>
                    ) : (
                      <span>View details</span>
                    )}
                    {mark > 0 && (
                      <b title={mark + ' marked'} aria-label={mark + ' marked'}>
                        {mark} marked
                      </b>
                    )}
                    {comments > 0 && (
                      <span aria-label={feedback} title={feedback}>
                        <MessagesSquare size={12} />
                        {comments}
                      </span>
                    )}
                  </span>
                </button>
                {onAdd && (
                  <button
                    className="node-plus"
                    tabIndex={-1}
                    title={'Add subsection to ' + n.title}
                    onClick={() => onAdd(n.id)}
                  >
                    <Plus size={15} />
                  </button>
                )}
                {kids > 0 && (
                  <button
                    className="node-fold"
                    tabIndex={-1}
                    aria-expanded={!closed.has(n.id)}
                    title={(closed.has(n.id) ? 'Expand ' : 'Collapse ') + n.title}
                    onClick={() => {
                      toggle(n.id)
                      ref.current?.focus({ preventScroll: true })
                    }}
                  >
                    {closed.has(n.id) ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className="tree-footer map-footer">
        <label className="map-path" title={trail.join(' › ')}>
          <div aria-live="polite" aria-atomic="true">
            <small>{trail.length > 1 ? trail.slice(0, -1).join(' › ') : 'Project root'}</small>
            <strong>
              <RichText compact>{chosen.title}</RichText>
            </strong>
          </div>
          <ChevronDown aria-hidden />
          <select aria-label="Selected section" value={chosen.id} onChange={(e) => onSelect(e.currentTarget.value)}>
            {order.map(({ item, level }) => (
              <option key={item.id} value={item.id}>
                {'　'.repeat(Math.min(level, 8))}
                {item.title} · {item.status}
              </option>
            ))}
          </select>
        </label>
        <div className="map-actions" role="group" aria-label="Selected section actions">
          <button
            type="button"
            className="ws-btn quiet map-open"
            onClick={() => onOpen(chosen.id)}
            title={'Open ' + chosen.title}
          >
            Open
            <ArrowUpRight aria-hidden />
          </button>
          {onAdd && (
            <button
              type="button"
              className="ws-btn quiet"
              title={'Add a child of ' + chosen.title}
              onClick={() => onAdd(chosen.id)}
            >
              <Plus aria-hidden />
              Add section
            </button>
          )}
          {children.has(chosen.id) && (
            <button
              type="button"
              className="ws-btn quiet"
              aria-expanded={!closed.has(chosen.id)}
              onClick={() => toggle(chosen.id)}
            >
              {closed.has(chosen.id) ? (
                <>
                  <ChevronDown aria-hidden />
                  Expand
                </>
              ) : (
                <>
                  <ChevronUp aria-hidden />
                  Collapse
                </>
              )}
            </button>
          )}
        </div>
        <MapTools name="tree" scale={scale} zoom={zoom} fit={() => fit()}>
          {sections.length > 1 && (
            <>
              <button
                className="ws-icon"
                type="button"
                title={fold ? 'Expand all' : 'Collapse branches'}
                disabled={!fold && children.size === 1}
                aria-description={
                  !fold && children.size === 1
                    ? 'Only the root has children. Collapse it with the selected section controls.'
                    : undefined
                }
                onClick={() => {
                  onSelect(root.id)
                  setClosed(fold ? new Set() : new Set([...children.keys()].filter((k) => k !== root.id)))
                  requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }))
                }}
              >
                {fold ? <ChevronsUpDown /> : <ChevronsDownUp />}
              </button>
              <i aria-hidden />
            </>
          )}
        </MapTools>
      </div>
    </div>
  )
}
function statusesIndex(s: Status) {
  return ['Open', 'In progress', 'In review', 'Complete'].indexOf(s)
}
