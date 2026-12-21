import { useRef, type RefObject } from 'react'
import {
  BookOpen,
  Code2,
  Database,
  FileText,
  FolderTree,
  Lightbulb,
  Search,
  Sigma,
  StickyNote,
  X,
} from 'lucide-react'
import type { Item, Project, Update } from './model'
import './knowledge.css'

export type ResearchViewProps = {
  project: Project
  selected: string
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onAdd: () => void
  onLink: (id?: string) => void
  update: Update
}

export const icons = {
  Section: FolderTree,
  Reference: BookOpen,
  Literature: FileText,
  Data: Database,
  Code: Code2,
  Theory: Sigma,
  Result: Lightbulb,
  Note: StickyNote,
}

export function SearchBox({
  inputRef,
  name,
  value,
  change,
}: {
  inputRef?: RefObject<HTMLInputElement | null>
  name: string
  value: string
  change: (value: string) => void
}) {
  const local = useRef<HTMLInputElement>(null)
  const input = inputRef ?? local
  return (
    <div className="kg-search quicksearch">
      <Search size={15} aria-hidden />
      <input
        ref={input}
        autoComplete="off"
        aria-label={name}
        placeholder={name + '…'}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key === 'Escape' &&
            value &&
            !event.repeat &&
            !event.nativeEvent.isComposing &&
            event.keyCode !== 229
          ) {
            event.stopPropagation()
            change('')
          }
        }}
      />
      {value && (
        <button
          aria-label="Clear search"
          title="Clear search"
          className="ws-icon compact"
          onClick={() => {
            change('')
            input.current?.focus()
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

export const searchable = (item: Item) =>
  [item.title, item.citation, item.url, item.year, item.objective, item.summary].join(' ').toLowerCase()

export const plural = (count: number, name: string) => count + ' ' + name + (count === 1 ? '' : 's')
