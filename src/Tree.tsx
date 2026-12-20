import { useState, useLayoutEffect, useRef, useMemo, useEffect } from 'react'
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Plus,
  Minus,
  Maximize,
  ListTodo,
  MessagesSquare,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Layers3,
} from 'lucide-react'
import type { Item, Status } from './model'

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
type TreeItem = Pick<
  Item,
  'id' | 'kind' | 'title' | 'parentId' | 'objective' | 'status' | 'tasks' | 'comments'
>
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
  const [cam, move] = useState({ x: 0, y: 0, k: 1 })
  const [moving, drag] = useState(false)
  const lastChild = useRef(new Map<string, string>())
  const pan = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  function fit(overview = true) {
    const el = ref.current
    if (!el) return
    const W = el.clientWidth,
      H = el.clientHeight - 85
    const fitScale = Math.min((W - 70) / w, (H - 36) / h, 1.15)
    const k = Math.max(overview ? 0.1 : 0.68, fitScale)
    const center = nodes.get(activeId.current) ?? nodes.get(root.id)!
    move({
      k,
      x: W / 2 - (k > fitScale ? center.x + box / 2 : (w === box + 56 ? box : w) / 2) * k,
      y:
        k > fitScale && h * k > H
          ? Math.max(H - h * k - 16, Math.min(28, H / 2 - (center.y + height / 2) * k))
          : Math.max(28, (H - h * k) / 2 + 4),
    })
  }
  function zoom(mult: number, px?: number, py?: number) {
    const e = ref.current!
    const x = px ?? e.clientWidth / 2,
      y = py ?? e.clientHeight / 2
    move((c) => {
      const k = Math.max(0.1, Math.min(1.75, c.k * mult))
      return { x: x + ((c.x - x) * k) / c.k, y: y + ((c.y - y) * k) / c.k, k }
    })
  }
  useLayoutEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => fit(false))
    observer.observe(el)
    fit(false)
    return () => observer.disconnect()
  }, [w, h, closed])
  useEffect(() => {
    const el = ref.current!
    function wheel(event: WheelEvent) {
      if ((event.target as Element).closest('.tree-bar')) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      if (event.ctrlKey || event.metaKey)
        zoom(Math.exp(-event.deltaY * 0.008), event.clientX - rect.x, event.clientY - rect.y)
      else
        move((c) => ({
          ...c,
          x: c.x - (event.shiftKey ? event.deltaY : event.deltaX),
          y: c.y - (event.shiftKey ? 0 : event.deltaY),
        }))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  useLayoutEffect(() => {
    if (!selected) return
    const p = nodes.get(selected)
    if (!p) {
      let node = sections.find((i) => i.id === selected)
      if (!node) return
      const next = new Set(closed)
      while (node?.parentId) {
        next.delete(node.parentId)
        node = sections.find((i) => i.id === node!.parentId)
      }
      setClosed(next)
      return
    }
    if (p.item.parentId) lastChild.current.set(p.item.parentId, selected)
    const el = ref.current!
    move((c) => {
      const left = c.x + p.x * c.k,
        top = c.y + p.y * c.k
      const right = left + box * c.k + 35,
        bottom = top + height * c.k + 102
      const mx = left < 34 ? 34 - left : Math.min(0, el.clientWidth - right)
      const my = top < 26 ? 26 - top : Math.min(0, el.clientHeight - bottom)
      return mx || my ? { ...c, x: c.x + mx, y: c.y + my } : c
    })
  }, [selected, nodes, sections, closed])
  function toggle(id: string) {
    const next = new Set(closed)
    if (next.has(id)) next.delete(id)
    else {
      next.add(id)
      onSelect(id)
    }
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
      className={'tree-map' + (moving ? ' moving' : '')}
      tabIndex={0}
      role="region"
      aria-label="Project tree. Use arrow keys to navigate, Enter to open."
      style={{
        backgroundPosition: cam.x + 'px ' + cam.y + 'px',
        backgroundSize: Math.max(14, cam.k * 24) + 'px ' + Math.max(14, cam.k * 24) + 'px',
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button,.tree-bar,.tree-node') || e.button !== 0) return
        ref.current?.setPointerCapture(e.pointerId)
        pan.current = { x: e.clientX, y: e.clientY, ox: cam.x, oy: cam.y }
        drag(true)
      }}
      onPointerMove={(e) => {
        const p = pan.current
        if (p) move((c) => ({ ...c, x: p.ox + e.clientX - p.x, y: p.oy + e.clientY - p.y }))
      }}
      onLostPointerCapture={() => {
        pan.current = null
        drag(false)
      }}
    >
      <div className="tree-space" style={{ transform: `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` }}>
        <svg width={w} height={h} className="branches" aria-hidden="true">
          {edges.map(([a, b]) => {
            const x = a.x + box / 2,
              y = a.y + height,
              ex = b.x + box / 2,
              ey = b.y
            return (
              <path
                key={b.item.id}
                className={selected === b.item.id || selected === a.item.id ? 'lit' : ''}
                d={`M${x} ${y} C${x} ${y + 53} ${ex} ${ey - 53} ${ex} ${ey}`}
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
                <strong>{n.title}</strong>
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
                  {mark > 0 && <b>{mark} marked</b>}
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
                  title={'Add subsection to ' + n.title}
                  onClick={() => onAdd(n.id)}
                >
                  <Plus size={15} />
                </button>
              )}
              {kids > 0 && (
                <button
                  className="node-fold"
                  title={(closed.has(n.id) ? 'Expand ' : 'Collapse ') + n.title}
                  onClick={() => toggle(n.id)}
                >
                  {closed.has(n.id) ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div className="tree-footer">
        <div className="keytips">
          {sections.length > 1 && (
            <>
              <span>
                <ArrowUp />
                <ArrowDown /> Level
              </span>
              <span>
                <ArrowLeft />
                <ArrowRight /> Sibling
              </span>
            </>
          )}
          <span>
            <CornerDownLeft /> Open
          </span>
        </div>
        <div className="tree-bar">
          {sections.length > 1 && (
            <>
              <button
                title={fold ? 'Expand all' : 'Collapse branches'}
                onClick={() => {
                  onSelect(root.id)
                  setClosed(fold ? new Set() : new Set([...children.keys()].filter((k) => k !== root.id)))
                  requestAnimationFrame(() => ref.current?.focus())
                }}
              >
                {fold ? <ChevronsUpDown /> : <ChevronsDownUp />}
              </button>
              <i />
            </>
          )}
          <button title="Zoom out (-)" onClick={() => zoom(1 / 1.2)}>
            <Minus />
          </button>
          <button className="scale" title="Reset zoom" onClick={() => zoom(1 / cam.k)}>
            {Math.round(cam.k * 100)}%
          </button>
          <button title="Zoom in (+)" onClick={() => zoom(1.2)}>
            <Plus />
          </button>
          <i />
          <button title="Fit tree (0)" onClick={() => fit()}>
            <Maximize />
          </button>
        </div>
      </div>
    </div>
  )
}
function statusesIndex(s: Status) {
  return ['Open', 'In progress', 'In review', 'Complete'].indexOf(s)
}
