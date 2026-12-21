import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pilot } from '../desktop-project.mjs'
import { testTree } from '../desktop-tree.mjs'
import { inspectTree, inspectGraph } from '../map-geometry.mjs'
import { button, field, invoke, projects, narrow } from './controls.mjs'

export async function openPilot({ page, data }, change) {
  const source = path.join(data, 'sample.json')
  const folder = path.join(data, 'draft')
  const p = await pilot()
  change?.(p)
  await mkdir(folder)
  await writeFile(source, JSON.stringify(p))
  const dialog = page.locator('dialog[open]')
  await button(page, 'Import project').click()
  await field(dialog, 'Project or workspace JSON').fill(source)
  await button(dialog, 'Preview import').click()
  await field(dialog, 'Destination folder').fill(folder)
  await button(dialog, 'Import project').click()
  await page.locator('.tree-map').waitFor()
  const [project] = await projects(page)
  return () => invoke(page, 'open_project', { id: project.id })
}

export async function treeMap(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app)
  const before = await snapshot()
  const map = page.locator('.tree-map')
  const fieldset = map.locator('.tree-footer')
  const caption = fieldset.locator('.map-path')
  const world = map.locator('.tree-space')
  const root = map.locator('.tree-root .node-main')
  const act = (name) => button(fieldset, name)
  await map.press('Home')
  for (const scale of [0.68, 0.9, 1, 1.75]) {
    const { controls } = await inspectTree(page, scale)
    console.log(Math.round(scale * 100) + '% · root add and first fold ' + controls.slice(-2).join(' / ') + ' px')
    await act('Open').press('Enter')
    await page.locator('.ins-modal').waitFor()
    await page.keyboard.press('Escape')
    await act('Add section').click()
    await page.locator('dialog[open] input[name=title]').waitFor()
    await page.keyboard.press('Escape')
    await act('Collapse').press('Enter')
    assert.equal(await map.locator('.tree-node').count(), 1)
    await act('Expand').press('Enter')
    await map.locator('.tree-node').nth(1).waitFor()
  }
  await inspectTree(page, 1.75)
  const interrupt = await map.evaluate((el) => {
    const world = el.querySelector('.tree-space')
    const canvas = el.querySelector('.map-viewport')
    const fit = el.querySelector('[title="Fit tree (0)"]')
    const view = () => new DOMMatrix(getComputedStyle(world).transform)
    fit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    fit.click()
    const animation = world.getAnimations()[0]
    if (!animation) return { error: 'No pointer movement' }
    animation.currentTime = 70
    const before = view()
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: -19, deltaY: -21 }))
    const after = view()
    return {
      x: after.e - before.e,
      y: after.f - before.f,
      k: after.a - before.a,
      running: world.getAnimations().length,
    }
  })
  assert.ok(
    Math.abs(interrupt.x - 19) < 1 && Math.abs(interrupt.y - 21) < 1 && Math.abs(interrupt.k) < 0.001,
    JSON.stringify(interrupt),
  )
  assert.equal(interrupt.running, 0)
  await act('Fit tree').press('Enter')
  assert.equal(await world.evaluate((el) => el.getAnimations().length), 0)
  const keyboardFit = await world.evaluate((el) => el.style.transform)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await act('Zoom in').click()
  await act('Fit tree').click()
  assert.equal(await world.evaluate((el) => el.style.transform), keyboardFit)
  assert.equal(await world.evaluate((el) => el.getAnimations().length), 0)
  await caption.locator('select').selectOption('effects')
  await caption.getByText('Sources of variation', { exact: true }).waitFor()
  assert.equal(await caption.getAttribute('title'), 'Finite-size effects › Results › Sources of variation')
  const restore = await narrow(page)
  const chosen = map.locator('.chosen .node-main')
  const reachable = () =>
    chosen.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      const frame = node.closest('.map-viewport').getBoundingClientRect()
      return rect.x >= frame.x && rect.right <= frame.right && rect.y >= frame.y && rect.bottom < frame.bottom
    })
  assert.ok(await reachable())
  await map.press('ArrowUp')
  await act('Collapse').click()
  await caption.locator('select').selectOption('effects')
  await chosen.getByText('Sources of variation').waitFor()
  assert.ok(await reachable())
  await restore()
  await map.press('Home')
  assert.equal(await root.getAttribute('aria-current'), 'true')
  assert.deepEqual((await snapshot()).document, before.document)
  await page.emulateMedia({ reducedMotion: null })
  await testTree(page)
  const after = await snapshot()
  assert.equal(after.document.items.find((i) => i.id === 'effects').parentId, 'manuscript')
  await quit()
  console.log(
    'Passed exact node and connector geometry, unscaled tree actions, interruption, reduced motion, path selection, collapse recovery, reparent, reorder and return.',
  )
}

export async function deepTree(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const label = 'A long observation with repeated values Ω 〇 · ' + 'sixth-record-'.repeat(10)
  const saved = await openPilot(app, (p) => {
    let parentId = 'effects'
    const sample = p.items.find((i) => i.id === 'discussion')
    for (let i = 1; i <= 13; i++) {
      const section = {
        ...structuredClone(sample),
        id: 'deep-' + i,
        parentId,
        title: i < 13 ? 'Level ' + i : label,
        tasks: [],
        comments: [],
        history: [],
      }
      p.items.push(section)
      parentId = section.id
    }
  })
  const before = await saved()
  const map = page.locator('.tree-map')
  const active = map.locator('.chosen .node-main')
  const footer = map.locator('.tree-footer')
  const selected = footer.locator('select')
  await selected.selectOption('deep-13')
  await page.waitForFunction(() => !document.querySelector('.tree-space')?.getAnimations().length)
  assert.equal(await active.locator('strong').textContent(), label)
  assert.ok((await footer.locator('.map-path').getAttribute('title')).endsWith('Level 12 › ' + label))
  const divider = page.getByRole('separator', { name: 'Projects pane width' })
  for (let i = 0; i < 6; i++) await divider.press('ArrowRight')
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const visible = await active.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const frame = node.closest('.map-viewport').getBoundingClientRect()
    return [
      rect.right <= frame.right,
      rect.left >= frame.left,
      rect.top >= frame.top,
      rect.bottom <= frame.bottom,
      node.scrollWidth <= node.clientWidth,
    ]
  })
  assert.deepEqual(visible, Array(5).fill(true))
  await button(footer, 'Fit tree').press('Enter')
  assert.ok(parseInt(await footer.locator('.scale').innerText()) < 30)
  await button(footer, 'Open').click()
  await page.locator('.ins-modal').getByRole('heading', { name: label.trim(), exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await selected.selectOption('results')
  await button(footer, 'Collapse').click()
  assert.equal(await map.locator('[data-section-id=deep-13]').count(), 0)
  await selected.selectOption('deep-13')
  await active.locator('strong').filter({ hasText: label }).waitFor()
  assert.equal(await footer.evaluate((el) => el.clientWidth >= el.scrollWidth - 1), true)
  assert.deepEqual((await saved()).document, before.document)
  await quit()
  console.log(
    'Passed long Unicode title, thirteen nested branches, resized sidebar, very small overview, full-size inspector and folded selection with no project changes.',
  )
}

export async function inspector(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const phrase = 'At L = 80 the recorded value is 1.05625.'
  const summary = Array.from({ length: 46 }, (_, i) =>
    i === 19 || i === 32 ? phrase : 'Observation ' + (i + 1) + ' · Keep μ fixed.',
  ).join('\n')
  const snapshot = await openPilot(app, (p) => {
    p.items.find((i) => i.id === 'effects').summary = summary
    p.items.find((i) => i.id === 'effects').tasks[0].result = 'Earlier calculation · 0.04375'
  })
  const before = await snapshot(),
    original = before.document.items.find((i) => i.id === 'effects')
  const task = original.tasks[0]
  const inspector = page.locator('.ins-modal'),
    pane = inspector.locator('.ins-pane')
  const doc = inspector.locator('.ins-scroll')
  const press = (key) => page.keyboard.press(key),
    act = (name) => button(inspector, name)
  const open = () => page.locator('[data-section-id=effects] .node-main').click()
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  await open()
  await inspector.evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)))
  const sentence = doc.locator('.ins-line[data-number="33"] span')
  await sentence.evaluate((el) => {
    el.scrollIntoView({ block: 'center' })
    getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, el.textContent.length)
  })
  const y = async () => Math.round((await sentence.boundingBox()).y)
  const top = await y()
  await act('History').click()
  await act('Overview').click()
  assert.ok(Math.abs((await y()) - top) <= 1)
  assert.equal(await page.evaluate(() => getSelection().toString()), phrase)
  await act('Comment on Current understanding · line 33').click()
  const comment = pane.locator('textarea[name=comment]')
  await comment.fill('   ')
  await act('Add instruction').click()
  assert.equal(await comment.evaluate((el) => el.validationMessage), 'Enter a comment.')
  await comment.fill('Use only the second instance of this value.')
  await act('Connections').click()
  await act('Overview').click()
  assert.equal(await comment.inputValue(), 'Use only the second instance of this value.')
  await comment.press('Escape')
  const confirm = page.getByRole('dialog', { name: 'Discard inspector edits?' })
  await button(confirm, 'Keep editing').click()
  assert.equal(await comment.evaluate((el) => document.activeElement === el), true)
  await act('Add instruction').click()
  await saved()
  assert.ok(Math.abs((await y()) - top) <= 1)
  const child = (await snapshot()).document.items.find((i) => i.id === 'effects')
  assert.deepEqual(child.comments[0].source, {
    field: 'summary',
    itemId: original.id,
    line: 33,
    revision: original.updated,
  })
  assert.equal(child.comments[0].quote, phrase)
  assert.equal(
    await act('Comments').evaluate(
      (button) => document.getElementById(button.getAttribute('aria-describedby'))?.innerText,
    ),
    '1',
  )
  await act('Comments').click()
  const thread = inspector.locator('.ins-comment').filter({ hasText: phrase })
  await thread.getByText('Review 2 matches').click()
  await act('View line 33').click()
  assert.ok(await act('Comment on Current understanding · line 33').evaluate((el) => document.activeElement === el))
  await act(task.title).click()
  await pane.getByText(task.result, { exact: true }).waitFor()
  assert.equal(await act('Complete ' + task.title).getAttribute('aria-pressed'), 'false')
  assert.equal(await act(task.title).getAttribute('aria-expanded'), 'true')
  await act('Edit task').click()
  await field(pane, 'Task title').fill('Do not save')
  await press('Escape')
  await button(confirm, 'Discard edits').click()
  await pane.locator('button:focus').filter({ hasText: 'Edit task' }).waitFor()
  await press('Escape')
  await doc.locator('.ins-task-main:focus').waitFor()
  assert.equal((await snapshot()).revision, before.revision + 1)

  const restore = await narrow(page)
  await page.waitForFunction(() => {
    const row = document.querySelector('.ins-task-main:focus')
    if (!row) return false
    const box = row.getBoundingClientRect()
    const area = row.closest('.ins-scroll').getBoundingClientRect()
    return box.top >= area.top - 1 && box.bottom <= area.bottom + 1
  })
  const { DatabaseSync } = await import('node:sqlite')
  function failure(sql) {
    const db = new DatabaseSync(path.join(before.folder, 'project.sqlite3'))
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  failure(
    "CREATE TRIGGER reject_inspector AFTER INSERT ON items BEGIN SELECT RAISE(ABORT,'inspector disk test'); END",
  )
  try {
    await act(task.title).click()
    await inspector.locator('.ins-document[inert]').waitFor({ state: 'attached' })
    await pane.getByLabel('Depth', { exact: true }).selectOption('Publication-ready')
    const error = page.getByRole('dialog', { name: 'Unsaved project changes' })
    await error.getByText(/inspector disk test/).waitFor()
    await error.getByText('View unsaved draft').click()
    assert.match(await field(error, 'Unsaved draft').inputValue(), /Publication-ready/)
    const unchanged = await snapshot()
    assert.equal(unchanged.revision, before.revision + 1)
    assert.equal(unchanged.document.items.find((i) => i.id === original.id).tasks[0].depth, task.depth)
  } finally {
    failure('DROP TRIGGER reject_inspector')
  }
  await button(page, 'Retry save').click()
  await saved()
  const next = await snapshot()
  assert.equal(next.revision, before.revision + 2)
  assert.equal(next.document.items.find((i) => i.id === original.id).tasks[0].depth, 'Publication-ready')
  await pane.getByText(task.result, { exact: true }).waitFor()
  await press('Escape')
  await doc.locator('.ins-task-main:focus').waitFor()
  await press('Escape')
  await inspector.waitFor({ state: 'hidden' })
  await page.locator('[data-section-id=effects] .node-main:focus').waitFor()
  await restore()
  await open()
  await act('Comments').click()
  await thread.getByText('Review 2 matches').waitFor()
  assert.equal(await thread.locator('time').getAttribute('datetime'), original.updated)
  await press('Escape')
  await quit()
  console.log(
    'Passed repeated line selection and revision, per-view scroll and edits, nested task focus, validation, failed inspector write, retry, history and return.',
  )
}

export async function graphMap(launch, quit) {
  const example = await launch(true)
  const open = button(example.page, 'Knowledge graph')
  await openPilot(example, (p) => {
    p.items = p.items.filter((i) => i.kind === 'Section')
    for (const i of p.items) i.contextIds = []
    p.links = []
  })
  await open.click()
  await example.page.getByText('Add your first knowledge item').waitFor()
  await quit()

  const app = await launch(true)
  const { page } = app
  const snapshot = await openPilot(app, (p) => {
    const note = p.items.find((i) => i.kind === 'Note')
    for (let i = 0; i < 20; i++) {
      p.items.push({
        ...note,
        history: [],
        comments: [],
        tasks: [],
        id: 'note' + i,
        title: i < 2 ? 'Shared title' : i === 19 ? 'Isolated item' : 'Observation ' + i + ' · ' + 'δ'.repeat(50),
      })
      if (i === 19) continue
      p.links.push({ id: 'extra' + i, from: 'note' + i, to: 'finding', label: 'Qualifies', locator: 'Note ' + i })
      if (i % 2 === 0)
        p.links.push({ id: 'reverse' + i, from: 'finding', to: 'note' + i, label: 'Uses', locator: 'Return ' + i })
    }
  })
  const before = await snapshot()
  await button(page, 'Knowledge graph').click()
  const graph = page.locator('.kg-graph')
  const near = button(graph, 'Direct links')
  const item = graph.locator('.kg-caption select')
  const query = field(graph, 'Search knowledge')
  const current = graph.locator('.kg-point[aria-current]')
  const settle = () =>
    graph.evaluate(async (el) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await Promise.all(
        el
          .querySelector('.kg-world')
          .getAnimations()
          .map((anim) => anim.finished.catch(() => {})),
      )
    })
  await graph.getByRole('heading', { name: 'Knowledge graph', level: 1 }).waitFor()
  const types = graph.getByRole('group', { name: 'Filter by type' })
  assert.equal(await types.getByRole('button').count(), 8)
  await query.fill('nothing to see')
  await graph.getByText('No matching items').waitFor()
  await query.press('Escape')
  await item.selectOption('note19')
  await near.click()
  await graph.getByText(/No direct links are recorded/).waitFor()
  assert.equal(await graph.locator('.kg-point').count(), 1)
  await near.click()
  for (const type of await types.locator('button').all()) await type.click()
  await graph.getByText('All matching types are hidden').waitFor()
  await button(graph, 'Reset filters').click()
  await item.selectOption('finding')
  await button(graph, 'Fit graph').click()
  await settle()
  const dense = await inspectGraph(page)
  assert.ok(dense.nodes >= 35 && dense.edges >= 49)
  await page.waitForFunction(() => {
    const icons = document.querySelectorAll('.kg-point i svg')
    return icons.length > 0 && [...icons].every((icon) => getComputedStyle(icon).willChange === 'auto')
  })
  await graph.locator('.kg-filters [data-kind=Code]').click()
  await near.click()
  await settle()
  const plane = graph.locator('.kg-relations')
  await plane.getByText('Hidden by filters').waitFor()
  assert.equal(await plane.locator('button.kg-relation').count(), 36)
  const incoming = plane.locator('[data-link=extra0]')
  const outgoing = plane.locator('[data-link=reverse0]')
  await incoming.getByText('Incoming · Qualifies').waitFor()
  await incoming.getByText('Note · Shared title (1 of 2)').waitFor()
  await outgoing.getByText('Outgoing · Uses').waitFor()
  assert.ok(
    (await incoming.getAttribute('aria-description')).includes('→ Qualifies → Result · Both inputs affect Q'),
  )
  const route = async (id) => graph.locator('g[data-edge="' + id + '"] .kg-route').getAttribute('d')
  assert.notEqual(await route('extra0'), await route('reverse0'))
  for (let i = 0; i < 7; i++) await button(graph, 'Zoom in').press('Enter')
  assert.equal(await graph.locator('.scale').innerText(), '250%')
  const view = await inspectGraph(page)
  await incoming.press('Enter')
  await page.locator('.ins-modal').getByRole('heading', { name: 'Shared title', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await incoming.evaluate((el) => new Promise((resolve) => requestAnimationFrame(resolve)))
  assert.equal(await incoming.evaluate((el) => el === document.activeElement), true)
  assert.equal(await current.getAttribute('data-id'), 'finding')
  assert.equal(await graph.locator('.kg-filters [data-kind=Code]').getAttribute('aria-pressed'), 'false')
  assert.equal((await inspectGraph(page)).transform, view.transform)
  await near.click()
  await item.selectOption('note1')
  await current.press('Enter')
  await page.locator('.ins-modal').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await item.inputValue(), 'note1')
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await button(graph, 'Fit graph').click()
  assert.equal(await graph.locator('.kg-world').evaluate((el) => el.getAnimations().length), 0)
  const stroke = await graph
    .locator('.kg-arrow')
    .first()
    .evaluate((path) => getComputedStyle(path).stroke)
  assert.ok(stroke && stroke !== 'none' && stroke !== 'transparent')
  assert.deepEqual((await snapshot()).document, before.document)
  await quit()
  console.log(
    'Passed empty, hidden, isolated and dense graphs, ' +
      dense.edges +
      ' directed paths, duplicate names, reciprocal links, 250% zoom, keyboard return and reduced forced colors.',
  )
}

export async function referenceLibrary(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const long = 'Study · ' + 'αΔ'.repeat(90)
  const citation = 'J. Q. Reader, A reliable comparison. ' + '測定 or measure · '.repeat(20).trim()
  const data = await openPilot(app, (p) => {
    const ref = p.items.find((i) => i.kind === 'Reference')
    p.items.push({
      ...ref,
      id: 'unlinked',
      title: long,
      url: 'https://example.test/records/' + 'a'.repeat(340),
      citation: '',
      history: [],
    })
    p.links.push({
      id: 'extra-locator',
      from: 'controlled',
      to: 'ref1',
      label: 'Cites',
      locator: 'Supplement · equation 7',
    })
    p.links.push({ id: 'extra-uses', from: 'ref1', to: 'original', label: 'Discusses', locator: 'Table 22' })
  })
  const before = await data()
  const external = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (['http:', 'https:'].includes(url.protocol) && !url.hostname.endsWith('.localhost')) external.push(req.url())
  })
  await button(page, 'References').click()
  const library = page.locator('.kg-library')
  const query = field(library, 'Search references')
  const ref = (id) => library.locator('[data-id="' + id + '"]')
  const row = ref('ref1')
  const expanded = async (id) => {
    await ref(id).locator('.kg-book').press('Enter')
    await ref(id).locator('.kg-usage').waitFor()
  }
  await library.getByRole('heading', { name: 'References', level: 1 }).waitFor()
  await library.getByRole('combobox', { name: 'Sort references' }).selectOption('title')
  await expanded('ref2')
  await ref('ref2').getByText('Factors', { exact: true }).waitFor()
  await expanded('ref1')
  for (const name of ['1 section', '1 knowledge item', '3 citations'])
    await button(row, 'Full factorial designs · ' + name).waitFor()
  await row.getByRole('heading', { name: 'Other project links', level: 4 }).waitFor()
  assert.equal(await row.locator('.kg-usage-row').count(), 4)
  assert.equal(await row.locator('.kg-usage-row').filter({ hasText: 'Controlled runs' }).count(), 2)
  await row.locator('[data-link=extra-uses]').getByText('Section · Outgoing · Discusses').waitFor()
  await query.fill('equation 7')
  assert.equal(await library.locator('.kg-ref-row').count(), 1)
  await row.locator('[data-link=extra-locator]').press('Enter')
  const inspector = page.locator('.ins-modal')
  await inspector.getByRole('heading', { name: 'Controlled runs', exact: true }).waitFor()
  await button(inspector, 'Connections').click()
  await inspector.locator('.ins-linked').filter({ hasText: 'Supplement · equation 7' }).waitFor()
  await page.keyboard.press('Escape')
  await row.locator('[data-link=extra-locator]:focus').waitFor()
  assert.equal(await query.inputValue(), 'equation 7')
  assert.equal(await row.getAttribute('aria-current'), 'true')
  await query.fill('zzzz')
  await library.getByText('No matching references').waitFor()
  await button(library, 'Show all references').click()
  await row.locator('[data-link=extra-locator]').waitFor()
  await ref('unlinked').getByText('No project links').waitFor()
  await ref('unlinked').getByText('No citation recorded').waitFor()
  await expanded('unlinked')
  await ref('unlinked')
    .getByRole('link', { name: 'Open source · ' + long })
    .waitFor()
  await query.fill('reliable comparison')
  await library.getByText('No matching references').waitFor()
  await query.fill('Study ·')
  await button(ref('unlinked'), long).click()
  await button(inspector, 'Edit node').click()
  await field(inspector, 'Citation').fill(citation)
  await field(inspector, 'Title').fill('Corrected identifier')
  await button(inspector, 'Save changes').click()
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  await button(inspector, 'Close node').click()
  await library.getByText('No matching references').waitFor()
  assert.ok(await query.evaluate((input) => document.activeElement === input))
  await query.fill('reliable comparison')
  const wide = await narrow(page)
  const article = ref('unlinked')
  await article.getByText(citation, { exact: true }).waitFor()
  assert.equal(
    await article.locator('.kg-address bdi').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    true,
  )
  await article
    .locator('.kg-citation span')
    .first()
    .evaluate((el) => getSelection().selectAllChildren(el))
  assert.equal(await page.evaluate(() => getSelection().toString()), citation)
  await wide()
  assert.deepEqual(external, [])
  const next = await data()
  assert.equal(next.revision, before.revision + 1)
  assert.deepEqual(next.document.links, before.document.links)
  await quit()
  console.log(
    'Passed exact locators and direction, citation counts, external separation, query and keyboard return, no-use, no-match, filtered rename and selectable long citation.',
  )
}
