import { useLayoutEffect } from 'react'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import { CheckMenuItem, Menu, MenuItem, Submenu, type MenuOptions, type SubmenuOptions } from '@tauri-apps/api/menu'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { deviceSetting, record } from './device'
import { sendMode } from './reading'
import { bindingIssue, captureKey, showKey, type Keys } from './shortcuts'

export const mac = navigator.platform.startsWith('Mac')
export const modifier = mac ? '⌘' : 'Ctrl+'
export const views = ['Project tree', 'Knowledge graph', 'References', 'Conversation'] as const
export const presenting = () => document.body.classList.contains('presenting')
const overlay = 'dialog[open],[role="dialog"],[role="menu"],[role="listbox"],.model-popup'
export function modalOpen() {
  return Array.from(document.querySelectorAll(overlay)).some((el) => !el.closest('.ws-popup[inert]'))
}

export const commands = {
  conversation: ['New conversation', 'CmdOrCtrl+N'],
  create: ['New project…', 'CmdOrCtrl+Shift+N'],
  import: ['Import project…'],
  restore: ['Restore backup…'],
  backup: ['Back up project…'],
  export: ['Export JSON…'],
  settings: ['Provider settings…', 'CmdOrCtrl+,'],
  search: ['Find in project…', 'CmdOrCtrl+K'],
  findDiscussion: ['Find in discussion…', 'CmdOrCtrl+F'],
  outline: ['Question outline…'],
  readingView: ['Toggle reading view'],
  addSection: ['Add section…'],
  addSource: ['Add source…'],
  parkDraft: ['Park or restore a draft…'],
  prompts: ['Research prompts…'],
  shortcuts: ['Remap shortcuts…'],
  layout: ['Projects and layout…'],
  presets: ['Display presets…'],
  alerts: ['Work alerts…'],
  nextArea: ['Next area', 'F6'],
  previousArea: ['Previous area', 'Shift+F6'],
  recent: ['Recent discussions…', 'CmdOrCtrl+Shift+K'],
  back: ['Go back', 'Alt+Left'],
  forward: ['Go forward', 'Alt+Right'],
  sidebar: ['Projects sidebar', 'CmdOrCtrl+B'],
  help: ['Keyboard shortcuts', 'F1'],
  updates: ['Check for updates…'],
  review: ['Open review inbox'],
  runs: ['Show runs'],
  usage: ['Project usage…'],
  compareAnswers: ['Compare saved answers…'],
  freshComparison: ['Compare new answers…'],
  checklists: ['Review checklists…'],
  challenge: ['Challenge an answer…'],
  preferences: ['Workspace settings…'],
  reading: ['Reading and contrast…'],
  sending: ['Sending questions…'],
  models: ['Model defaults…'],
  ...(Object.fromEntries(views.map((view, index) => [view, [view + '  (' + (index + 1) + ')']])) as Record<
    (typeof views)[number],
    string[]
  >),
}
export type Id = keyof typeof commands | (typeof views)[number]
type Subcommand = { id: string; label: string; aliases: string; run: () => void }
type Handler = {
  run?: () => void
  checked?: boolean
  target?: string
  title?: string
  reason?: string
  aliases?: string
  entries?: Subcommand[]
}
export const settingsIndex = {
  preferences: 'customize preferences device personal workspace settings',
  reading: 'larger text smaller text reading size column width font contrast display zoom',
  sending: 'send shortcut enter key multiline question composer new line return recover unsent draft crash',
  settings: 'providers accounts configure models connections sign in',
  models: 'model defaults role investigation personal project inheritance destination override',
  shortcuts: 'remap shortcuts keybindings keyboard record conflicts reset',
  layout: 'projects sidebar folders density compact comfortable more remember last view reopen',
  presets: 'presets reading writing review arrangements save current view reset display import export layout',
  alerts: 'work alerts desktop notifications sound completion approval attention failures',
}
export type SettingsPage = keyof typeof settingsIndex
const aliases: Partial<Record<Id, string>> = {
  review: 'what changed concerns objections check findings',
  runs: 'history progress stop work',
  usage: 'token totals reporting coverage launches',
  compareAnswers: 'independent comparison A B models replies',
  freshComparison: 'fresh independent comparison two approvals answers A B models',
  checklists: 'steps correction resume checklist progress',
  recent: 'switch recent discussions history',
  back: 'previous answer history',
  forward: 'next history',
  challenge: 'critique independent review second opinion',
  ...settingsIndex,
  create: 'start manual assisted project',
  sidebar: 'toggle collapse pane show hide',
  help: 'keys bindings help',
  updates: 'app version release upgrade restart',
  conversation: 'new question ask',
  Conversation: 'chat discussion messages',
  References: 'library sources bibliography',
}
export type ActionChoice = {
  current?: boolean
  id: Id
  entry?: string
  label: string
  keys: string
  aliases: string
  title?: string
  target?: string
  reason?: string
}
export const commandIds = Object.keys(commands) as Id[]
export const labelOf = (id: string) => commands[id as Id][0].replace(/  \(\d\)$/, '').replace(/…$/, '')
export const defaults = Object.fromEntries(commandIds.map((id) => [id, commands[id][1] ?? '']))
export function bindingError(keys: Keys, mode = sendMode.current()) {
  for (const id of commandIds) {
    const error = bindingIssue(id, keys[id] ?? '', keys, mode, labelOf)
    if (error) return labelOf(id) + ' · ' + error
  }
  return ''
}
export const bindings = deviceSetting<Keys>('shortcuts', {}, (value) => {
  const saved = record(value)
  const overrides = Object.fromEntries(
    commandIds
      .filter((id) => typeof saved[id] === 'string' && saved[id] !== defaults[id])
      .map((id) => [id, saved[id] as string]),
  )
  return bindingError({ ...defaults, ...overrides }) ? {} : overrides
})
export const effectiveKeys = () => ({ ...defaults, ...bindings.current() })
const keyOf = (id: Id) => bindings.current()[id] ?? defaults[id]
export const shortcut = (id: Id) => showKey(keyOf(id), mac)
export const keyHint = (id: Id, title = labelOf(id)) => ({
  title: title + (shortcut(id) ? ' (' + shortcut(id) + ')' : ''),
  'aria-keyshortcuts': showKey(keyOf(id), mac, true) || undefined,
})
// Native menus do not distinguish mutually exclusive views. Shared shortcuts
// get a visible hint in both menus and a single, view-aware DOM handler.
function menuKeys(keys: Keys, id: Id) {
  const key = keys[id] || null
  const shared = key && commandIds.some((other) => other !== id && keys[other] === key)
  return {
    text: commands[id][0] + (shared ? '  ' + showKey(key, mac) : ''),
    accelerator: shared ? null : key,
  }
}
let updating = false
export async function saveBindings(overrides: Keys) {
  if (updating) return 'A shortcut change is still being applied.'
  const next = { ...defaults, ...overrides }
  const error = bindingError(next)
  if (error) return error
  const before = effectiveKeys()
  const changed = commandIds.filter(
    (id) => JSON.stringify(menuKeys(next, id)) !== JSON.stringify(menuKeys(before, id)),
  )
  updating = true
  async function apply(map: Keys) {
    for (const id of changed) await items.get(id)?.setAccelerator(null)
    for (const id of changed) {
      const { text, accelerator } = menuKeys(map, id)
      const item = items.get(id)
      if (!item) throw new Error('Missing native command')
      await item.setText(text)
      if (accelerator) await item.setAccelerator(accelerator)
    }
  }
  try {
    await apply(next)
    const failure = bindings.save(overrides)
    if (!failure) return ''
    await apply(before)
    return failure
  } catch {
    try {
      await apply(before)
    } catch {
      /* The DOM still uses the previous settings. */
    }
    return 'The desktop menu could not use this shortcut. Your previous key is still active.'
  } finally {
    updating = false
  }
}
// Capture the original command targets before Find takes focus and temporarily
// disables other menus. Resolve the live handler again after closing the dialog.
export function commandChoices(): ActionChoice[] {
  return (Object.keys(commands) as Id[]).flatMap((id) => {
    const handler = handlers.get(id)
    if (id === 'search' || !handler || (!handler.run && !handler.reason)) return []
    return [
      {
        id,
        current: handler.checked,
        label: commands[id][0].replace(/  \(\d\)$/, ''),
        keys: shortcut(id),
        aliases: handler.aliases ?? aliases[id] ?? '',
        title: handler.title,
        target: handler.target,
        reason: handler.run ? undefined : handler.reason,
      },
      ...(handler.entries ?? []).map((e) => ({
        id,
        entry: e.id,
        label: e.label,
        keys: '',
        aliases: e.aliases,
        target: handler.target,
      })),
    ]
  })
}
export function runChoice(choice: ActionChoice, project: string, unavailable: (message: string) => void) {
  requestAnimationFrame(() => {
    const handler = handlers.get(choice.id)
    if (
      document.querySelector<HTMLElement>('.workspace')?.dataset.project === project &&
      !choice.reason &&
      handler?.target === choice.target &&
      availability()(choice.id)
    ) {
      if (!choice.entry) return dispatch(choice.id)
      const entry = handler?.entries?.find((e) => e.id === choice.entry)
      if (entry) return entry.run()
    }
    unavailable('This action is no longer available here. Open Find again to refresh the list.')
  })
}
const handlers = new Map<Id, Handler>()
const items = new Map<Id, MenuItem | CheckMenuItem>()
const enabled = new Map<Id, boolean>()
const checked = new Map<Id, boolean>()
let composing = false
let scheduled = false

// Some WebView2 IMEs deliver the final key without setting isComposing.
export function composingText(event: KeyboardEvent) {
  return composing || event.isComposing || event.keyCode === 229
}

// Native menu accelerators may bypass DOM key handlers. Check the same guards
// both when displaying the menu and when dispatching a queued command.
function availability() {
  const blocked = composing || presenting() || modalOpen()
  const sidebar = !!document.querySelector('.desktop.overlay-open')
  return (id: Id) => !!handlers.get(id)?.run && !blocked && (!sidebar || id === 'sidebar')
}
export function dispatch(id: Id) {
  if (availability()(id)) handlers.get(id)?.run?.()
  checked.delete(id) // A native check item toggles itself, even on the current view.
  scheduleSync()
}
function scheduleSync() {
  if (scheduled) return
  scheduled = true
  queueMicrotask(sync)
}
function sync() {
  scheduled = false
  const available = availability()
  for (const [id, item] of items) {
    const active = available(id)
    if (enabled.get(id) !== active) {
      enabled.set(id, active)
      void item.setEnabled(active)
    }
    const selected = !!handlers.get(id)?.checked
    if (item instanceof CheckMenuItem && selected !== checked.get(id)) {
      checked.set(id, selected)
      void item.setChecked(selected)
    }
  }
}

export function useCommands(actions: Partial<Record<Id, Handler>>) {
  useLayoutEffect(() => {
    const entries = Object.entries(actions) as [Id, Handler][]
    for (const [id, action] of entries) handlers.set(id, action)
    scheduleSync()
    return () => {
      for (const [id] of entries) handlers.delete(id)
      scheduleSync()
    }
  })
}

const separator = { item: 'Separator' } as const
const copy = { item: 'Copy' } as const
const selectAll = { item: 'SelectAll' } as const
const editing = [
  { item: 'Undo' },
  { item: 'Redo' },
  separator,
  { item: 'Cut' },
  copy,
  { item: 'Paste' },
  separator,
  selectAll,
] as const

async function installBar() {
  await Promise.all(
    Object.entries(commands).map(async ([name]) => {
      const id = name as Id
      const { text, accelerator } = menuKeys(effectiveKeys(), id)
      const options = {
        id,
        text,
        accelerator: accelerator ?? undefined,
        enabled: false,
        action: () => dispatch(id),
      }
      const item =
        id === 'sidebar' || views.some((view) => view === id)
          ? await CheckMenuItem.new({ ...options, checked: false })
          : await MenuItem.new(options)
      items.set(id, item)
    }),
  )
  const get = (id: Id) => items.get(id)!
  const exit = {
    text: mac ? 'Quit r3lemma' : 'Exit',
    accelerator: mac ? 'Cmd+Q' : undefined,
    action: () => void getCurrentWindow().close(),
  }
  const main: SubmenuOptions[] = []
  if (mac)
    main.push({
      text: 'r3lemma',
      items: [
        get('settings'),
        separator,
        { item: 'Services' },
        separator,
        { item: 'Hide' },
        { item: 'HideOthers' },
        { item: 'ShowAll' },
        separator,
        exit,
      ],
    })
  main.push(
    {
      text: '&File',
      items: [
        get('conversation'),
        get('create'),
        separator,
        get('import'),
        get('restore'),
        get('backup'),
        get('export'),
        ...(mac ? [] : [separator, get('settings'), separator, exit]),
      ],
    },
    {
      text: '&Edit',
      items: [
        ...editing,
        separator,
        get('search'),
        get('findDiscussion'),
        get('outline'),
        get('readingView'),
        get('addSection'),
        get('addSource'),
        get('parkDraft'),
        get('prompts'),
      ],
    },
    {
      text: '&View',
      items: [
        get('sidebar'),
        separator,
        ...views.map(get),
        separator,
        get('review'),
        get('runs'),
        get('usage'),
        get('checklists'),
        get('compareAnswers'),
        get('freshComparison'),
        get('challenge'),
        separator,
        get('preferences'),
        get('nextArea'),
        get('previousArea'),
        separator,
        get('back'),
        get('forward'),
        get('recent'),
      ],
    },
    {
      text: '&Help',
      items: [
        get('help'),
        get('shortcuts'),
        separator,
        get('reading'),
        get('layout'),
        get('presets'),
        get('sending'),
        get('models'),
        get('alerts'),
        separator,
        get('updates'),
      ],
    },
  )
  menuHeadings = await Promise.all(main.map((options) => Submenu.new(options)))
  const bar = await Menu.new({ items: menuHeadings })
  await bar.setAsAppMenu()
  sync()
  // Dialogs also open in the inspector and in portaled model pickers.
  let wasOpen = modalOpen()
  new MutationObserver(() => {
    const open = modalOpen()
    if (open !== wasOpen) {
      wasOpen = open
      sync()
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'role', 'inert'],
  })
}

// Keep one native menu per set of actions. Only the most recent invocation
// owns the target. An old menu must never act on another project or passage.
type Action = { label: string; run: () => void }
type Point = Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault'> & {
  currentTarget: EventTarget | null
}
const popups = new Map<string, Promise<Menu>>()
let target: { element: Element; actions: Action[] } | undefined
let menuHeadings: Submenu[] = []
let menuChange = Promise.resolve()

// A dialog already disables commands. During presentation also block the
// native menus themselves, including built-in editing items. Serialize native
// changes so a rapid exit cannot leave a heading disabled.
export function setPresentationMenus() {
  target = undefined
  scheduleSync()
  menuChange = menuChange
    .then(async () => {
      const active = !presenting()
      await Promise.all(menuHeadings.map((item) => item.setEnabled(active)))
    })
    .catch((error) => console.error('Desktop menu headings unavailable', error))
}
function popup(e: Point, key: string, element: Element, contents: MenuOptions['items'], actions: Action[] = []) {
  e.preventDefault()
  if (presenting()) return
  const current = { element, actions }
  target = current
  let menu = popups.get(key)
  if (!menu) {
    menu = Menu.new({
      items: [
        ...(contents ?? []),
        ...actions.map(({ label }, index) => ({
          text: label,
          action: () => {
            if (!presenting() && target?.element.isConnected && target.actions[index]?.label === label)
              target.actions[index].run()
            target = undefined
          },
        })),
      ],
    })
    popups.set(key, menu)
  }
  const point = new LogicalPosition(e.clientX, e.clientY)
  void menu
    .then((m) => {
      if (!presenting() && target === current && element.isConnected) return m.popup(point)
    })
    .catch((error) => {
      popups.delete(key)
      console.error('Could not open the desktop menu', error)
    })
}

export function sectionMenu(e: React.MouseEvent, open: () => void, add: () => void) {
  popup(
    e,
    'section',
    e.currentTarget,
    [],
    [
      { label: 'Open in inspector', run: open },
      { label: 'Add subsection…', run: add },
    ],
  )
}

export function answerMenu(
  e: React.MouseEvent,
  selection: string,
  answer: string,
  show: (action: 'inspect' | 'keep' | 'ask') => void,
  report: (error: string) => void,
) {
  popup(e, selection ? 'quote' : 'answer', e.currentTarget, selection ? [copy, separator] : [], [
    ...(!selection
      ? [
          {
            label: 'Copy full answer',
            run: () => {
              void navigator.clipboard
                .writeText(answer)
                .catch(() => report('Could not copy the answer. Select its text and use Copy.'))
            },
          },
        ]
      : []),
    { label: 'Why?', run: () => show('inspect') },
    { label: selection ? 'Use in draft…' : 'Use full answer in draft…', run: () => show('keep') },
    { label: 'Ask about this…', run: () => show('ask') },
  ])
}

function contextMenu(e: MouseEvent) {
  if (e.defaultPrevented) return
  e.preventDefault()
  const element = e.target
  if (!(element instanceof Element)) return
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    if (element.matches(':disabled') || element.selectionStart === null) return
    element.focus({ preventScroll: true })
    if (element.readOnly) popup(e, 'readonly', element, [copy, selectAll])
    else popup(e, 'editing', element, [...editing])
    return
  }
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.containsNode(element, true)) return
  // A selection may survive a right-click in the margin of its containing panel.
  const onText = Array.from(selection.getRangeAt(0).getClientRects()).some(
    (rect) =>
      e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom,
  )
  if (onText || !e.isTrusted) popup(e, 'copy', element, [copy])
}

function keydown(event: KeyboardEvent) {
  if (composingText(event) || event.defaultPrevented) return
  if (presenting()) {
    if (event.altKey || event.ctrlKey || event.metaKey || ['ContextMenu', 'F5', 'F10'].includes(event.key))
      event.preventDefault()
    return
  }
  if ((event.target as Element)?.closest?.('[data-capturing]')) return
  const { key, altKey, shiftKey, ctrlKey, metaKey } = event
  if (key === 'ContextMenu' || (key === 'F10' && shiftKey)) {
    event.preventDefault()
    if (event.repeat) return
    const focused = document.activeElement
    const el = focused?.matches('.tree-map') ? focused.querySelector('.chosen .node-main') : focused
    if (!el) return
    const box = el.getBoundingClientRect()
    el.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: box.left + 8,
        clientY: box.bottom,
      }),
    )
    return
  }
  const mod = mac ? metaKey : ctrlKey
  const lower = key.toLowerCase()
  if (!altKey && (key === 'F5' || (mod && ['r', 'p', 'u', 's'].includes(lower)))) {
    event.preventDefault()
    return
  }
  const candidate = captureKey(event, mac)
  if (!candidate) return
  const matches = commandIds.filter((id) => candidate === keyOf(id))
  const id = matches.find((id) => handlers.get(id)?.run)
  if (id) {
    event.preventDefault()
    if (!event.repeat) dispatch(id)
  }
}

export function installDesktopMenus() {
  function composition(event: Event) {
    composing = event.type === 'compositionstart'
    scheduleSync()
  }
  window.addEventListener('compositionstart', composition)
  window.addEventListener('compositionend', composition)
  window.addEventListener('blur', composition)
  document.addEventListener('contextmenu', contextMenu)
  window.addEventListener('keydown', keydown, true)
  return installBar()
}
