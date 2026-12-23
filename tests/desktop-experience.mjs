import { modelTrigger } from './model-picker.mjs'
import { composerAction } from './composer-actions.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const native = (pid, operation, ...args) =>
  JSON.parse(
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-File', 'tests/desktop-window.ps1', pid, operation, ...args].map(String),
      { encoding: 'utf8', windowsHide: true, timeout: 15000 },
    ),
  )
const button = (where, name) => where.getByRole('button', { name, exact: true })
const field = (where, name) => where.getByRole('textbox', { name, exact: true })
const titles = (list) => list.map((item) => item.title.split('\t')[0])
export async function testExperience(launch, quit, directory) {
  const { page, pid } = await launch()
  if (process.argv.includes('--interactions-only')) {
    await interactions(page, pid, directory)
    return quit()
  }
  const keyboard = (key) => page.keyboard.press(key)
  const question = field(page, 'Your question')
  await question.waitFor()
  const bar = native(pid, 'bar').items
  assert.deepEqual(titles(bar), ['File', 'Edit', 'View', 'Help'])
  const system = native(pid, 'systemMenu').commands
  for (const id of [0xf010, 0xf000, 0xf020, 0xf030, 0xf060]) assert.ok(system.includes(id))
  assert.equal(bar[0].children.find((i) => i.title.startsWith('Export')).enabled, false)
  assert.equal(bar[2].children[0].checked, true)
  await keyboard('Control+k')
  await field(page, 'Find actions').waitFor()
  await keyboard('Escape')
  native(pid, 'command', 0, 6)
  await delay(120)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  const start = await question.boundingBox()
  await question.focus()
  await page.keyboard.insertText('First')
  await keyboard('Shift+Enter')
  await page.keyboard.insertText('second')
  assert.equal(await question.inputValue(), 'First\nsecond')
  assert.ok(Math.abs((await question.boundingBox()).y - start.y) < 2)
  await keyboard('Control+z')
  assert.equal(await question.inputValue(), 'First\n')
  await keyboard('Control+y')
  assert.equal(await question.inputValue(), 'First\nsecond')
  await question.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    for (const key of ['Enter', '1', 'b', 'n'])
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          key,
          ctrlKey: ['b', 'n'].includes(key),
          isComposing: true,
        }),
      )
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  assert.equal(await page.locator('dialog[open],.project-list .project').count(), 0)
  assert.ok(await page.locator('.desktop.expanded').count())
  await question.fill('An unsent question\nand its second line.')
  const previous = await question.inputValue()
  for (const key of ['F5', 'Control+r', 'Control+u', 'Control+p']) await keyboard(key)
  await delay(200)
  assert.equal(await question.inputValue(), previous)
  await question.evaluate((el) => el.setSelectionRange(3, 9))
  await keyboard('Shift+F10')
  await delay(250)
  const edit = native(pid, 'popup').items
  assert.deepEqual(titles(edit), ['Undo', 'Redo', '', 'Cut', 'Copy', 'Paste', '', 'Select All'])
  await delay(150)
  assert.deepEqual(await question.evaluate((el) => [el.selectionStart, el.selectionEnd]), [3, 9])
  await page.locator('.brand').click({ button: 'right' })
  assert.deepEqual(native(pid, 'popup').items, [])
  // Use a private paste event so the test never reads the user's clipboard.
  const handoff = await readFile('skills/r3lemma-handoff/example.md', 'utf8')
  await question.evaluate((el, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  }, handoff)
  const preview = field(page, 'Conversation or handoff')
  assert.equal(await preview.inputValue(), handoff.replaceAll('\r\n', '\n'))
  await keyboard('Escape')
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await question.inputValue(), previous)
  native(pid, 'command', 3, 0)
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await help.waitFor()
  for (const key of ['Tab', 'Shift+Tab']) {
    await keyboard(key)
    assert.ok(await help.evaluate((el) => el.contains(document.activeElement)))
  }
  await keyboard('Control+b')
  await keyboard('Escape')
  await help.waitFor({ state: 'hidden' })
  assert.ok(await page.locator('.desktop.expanded').count())
  await keyboard('F1')
  await help.waitFor()
  await keyboard('Escape')
  await help.waitFor({ state: 'hidden' })
  native(pid, 'systemClose')
  await button(page, 'Keep editing').waitFor()
  assert.ok(await button(page, 'Keep editing').evaluate((el) => el === document.activeElement))
  // PostMessage returns before WebView2 sees the second request. Wait for
  // delivery with the draft and prompt still present, before clearing either.
  await page.evaluate(async () => {
    const tauri = window.__TAURI_INTERNALS__
    const event = 'tauri://close-requested'
    const handler = tauri.transformCallback(async ({ id }) => {
      window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener(event, id)
      await tauri.invoke('plugin:event|unlisten', { event, eventId: id })
      window.secondCloseDelivered = true
    })
    await tauri.invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler })
  })
  native(pid, 'close')
  await page.waitForFunction(() => window.secondCloseDelivered)
  assert.equal(await page.locator('dialog[open]').count(), 1)
  assert.equal(await question.inputValue(), previous)
  await keyboard('Escape')
  await button(page, 'Keep editing').waitFor({ state: 'hidden' })
  assert.equal(await question.inputValue(), previous)
  await question.fill('')
  await page.screenshot({ path: '.ui-test/desktop-start.png' })
  const divider = page.getByRole('separator', { name: 'Projects pane width' })
  const waitForWidth = (width) =>
    page.locator(`[role="separator"][aria-label="Projects pane width"][aria-valuenow="${width}"]`).waitFor()
  await divider.press('ArrowRight')
  await waitForWidth(250)
  const box = await divider.boundingBox()
  await page.mouse.move(box.x + 4, box.y + 55)
  await page.mouse.down()
  await page.mouse.move(290, box.y + 55)
  await page.mouse.up()
  await waitForWidth(290)
  await keyboard('Control+b')
  await button(page, 'Show projects').waitFor()
  assert.equal(native(pid, 'bar').items[2].children[0].checked, false)
  native(pid, 'place')
  await delay(350)
  const normal = native(pid, 'bounds').bounds
  native(pid, 'maximize')
  await delay(400)
  assert.equal(native(pid, 'bounds').maximized, true)
  await quit()
  console.log('Passed native desktop menus, keyboard routing and guarded shutdown.')
  const location = path.join(directory, 'window.json')
  const placement = JSON.parse(await readFile(location, 'utf8'))
  assert.equal(placement.maximized, true)
  const reopened = await launch()
  assert.equal(native(reopened.pid, 'bounds').maximized, true)
  await button(reopened.page, 'Show projects').click()
  assert.equal(
    await reopened.page.getByRole('separator', { name: 'Projects pane width' }).getAttribute('aria-valuenow'),
    '290',
  )
  native(reopened.pid, 'restore')
  await delay(350)
  const restored = native(reopened.pid, 'bounds').bounds
  for (const [edge, value] of Object.entries(normal))
    assert.ok(Math.abs(value - restored[edge]) < 3, JSON.stringify({ normal, restored }))
  native(reopened.pid, 'minimize')
  await delay(250)
  assert.equal(native(reopened.pid, 'bounds').minimized, true)
  await quit(() => native(reopened.pid, 'close'))
  const next = await launch()
  const state = native(next.pid, 'bounds')
  assert.equal(state.minimized, false)
  assert.equal(state.maximized, false)
  await quit()
  await writeFile(location, '{invalid preference')
  const fallback = await launch()
  assert.equal(native(fallback.pid, 'bounds').minimized, false)
  await interactions(fallback.page, fallback.pid, directory)
  await quit()
  console.log('Passed sidebar resize, restore down, minimize, restart and corrupt preferences.')
}

// Exercise the actual Tauri drag listeners, including physical pixel conversion.
// The native OS drag source is a separate manual check.
export async function drag(page, type, paths, selector) {
  await page.evaluate(
    ({ type, paths, selector }) => {
      const event = 'tauri://drag-' + type
      const registry = Object.values(Object.getOwnPropertyDescriptors(window))
        .map((d) => d.value)
        .find((v) => v && typeof v === 'object' && Object.hasOwn(v, event))
      if (!registry) throw Error('Missing file drop listener for ' + event)
      const rect = document.querySelector(selector).getBoundingClientRect()
      const position = {
        x: Math.round((rect.x + rect.width / 2) * devicePixelRatio),
        y: Math.round((rect.y + rect.height / 2) * devicePixelRatio),
      }
      for (const id of Object.getOwnPropertyNames(registry[event])) {
        window.__TAURI_INTERNALS__.runCallback(registry[event][id].handlerId, {
          id,
          event,
          payload: { position, paths },
        })
      }
    },
    { type, paths, selector },
  )
}

async function interactions(page, pid, directory) {
  const keyboard = (key) => page.keyboard.press(key)
  const box = field(page, 'Your question')
  const dialog = page.locator('dialog[open]').last()
  async function checkExplorer(action, expected) {
    if (!process.argv.includes('--file-manager')) return
    const target = await dialog.locator('.ws-quote bdi').textContent()
    if (expected) assert.equal(target, expected)
    await button(dialog, action).click()
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-File', 'tests/desktop-explorer.ps1', path.dirname(directory), target],
      { windowsHide: true, timeout: 15000 },
    )
    await page.bringToFront()
    assert.equal(await dialog.getByRole('alert').count(), 0)
    console.log('Verified Explorer destination for ' + (await dialog.getAttribute('aria-label')) + '.')
  }
  const command = (i, j) => native(pid, 'command', i, j)
  const popup = async (...choice) => {
    await delay(200)
    const result = native(pid, 'popup', ...choice)
    await delay(120)
    return titles(result.items)
  }
  const text = 'Compare these two observations.'
  await box.fill(text)
  await page.locator('.draft-status').waitFor()
  const files = [path.join(directory, 'measurements Δ.csv')]
  await writeFile(files[0], 'k,v\n1,0.2\n')
  await drag(page, 'enter', files, '.brand')
  await page.locator('[data-file-drop=outside]').waitFor()
  await drag(page, 'over', files, '.ask-box')
  await page.locator('[data-file-drop=inside]').waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await page.locator('.file-drop-hint,[data-file-drop]').count(), 0)
  await drag(page, 'enter', files, '.ask-box')
  await drag(page, 'leave', files, '.ask-box')
  assert.equal(await page.locator('.file-drop-hint').count(), 0)
  await drag(page, 'enter', files, '.brand')
  await drag(page, 'drop', files, '.brand')
  assert.equal(await dialog.count(), 0)
  await composerAction(page, 'Add excerpt')
  await drag(page, 'enter', files, 'dialog')
  await page.getByText('Files can’t be dropped here').waitFor()
  await drag(page, 'drop', files, 'dialog')
  await field(dialog, 'Excerpt name').waitFor()
  await keyboard('Escape')
  await drag(page, 'enter', files, '.ask-box')
  await drag(page, 'drop', files, '.ask-box')
  await dialog.getByText('measurements Δ.csv').waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await button(dialog, 'measurements Δ.csv').click()
  const preview = field(dialog, 'File contents')
  await preview.focus()
  await preview.evaluate((el) => el.setSelectionRange(0, 3))
  await keyboard('ContextMenu')
  assert.deepEqual(await popup(), ['Copy', 'Select All'])
  assert.equal(await preview.inputValue(), 'k,v\n1,0.2\n')
  await button(dialog, 'Keep selected text').click()
  await dialog.getByText(/Lines 1–1/).waitFor()
  await button(dialog, 'Attach selection').click()
  const remove = button(page, 'Remove measurements Δ.csv')
  await remove.waitFor()
  const folder = path.join(directory, 'lab notes')
  await mkdir(folder)
  await writeFile(path.join(folder, 'note.md'), 'This stays private.')
  await writeFile(path.join(folder, 'binary.exe'), 'Unsupported file')
  await composerAction(page, 'Attach files or conversation')
  for (const type of ['enter', 'drop']) await drag(page, type, [folder], 'dialog[open] .dialog-stack')
  await dialog.getByText(/Unsupported format/).waitFor()
  assert.equal(await field(dialog, 'File contents').count(), 0)
  assert.equal(await dialog.locator('.candidate button:enabled').count(), 1)
  assert.equal(await dialog.locator('.candidate button:disabled').count(), 1)
  await keyboard('Escape')
  assert.equal(await box.inputValue(), text)
  await remove.click()
  assert.equal(await page.locator('.attachments').count(), 0)
  assert.equal(await page.locator('.project-list .project').count(), 0)
  console.log('Passed drag targeting, modal exclusion, review and cancellation.')
  await composerAction(page, 'Paste answer')
  await field(dialog, 'External answer').fill('First result. A precise sentence. Next result.')
  await button(dialog, 'Save exchange').click()
  const answer = page.locator('.answer').first()
  await answer.waitFor()
  await box.fill('How does the next set compare?')
  await composerAction(page, 'Paste answer')
  const secondReply = 'A different answer about the next set.'
  await field(dialog, 'External answer').fill(secondReply)
  await button(dialog, 'Save exchange').click()
  const nextAnswer = page.locator('.answer').nth(1)
  await nextAnswer.waitFor()
  await answer.focus()
  const selectSentence = () =>
    answer.evaluate((node) => {
      const range = document.createRange()
      range.setStart(node.firstChild, 14)
      range.setEnd(node.firstChild, 33)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })
  await selectSentence()
  await keyboard('Shift+F10')
  assert.deepEqual(await popup(2), ['Copy', '', 'Why?', 'Use in draft…', 'Ask about this…'])
  assert.equal(await field(dialog, 'Wording').inputValue(), 'A precise sentence.')
  await keyboard('Escape')
  await selectSentence()
  await nextAnswer.click({ button: 'right' })
  assert.deepEqual(await popup(1), ['Copy full answer', 'Why?', 'Use full answer in draft…', 'Ask about this…'])
  assert.equal(await dialog.getByRole('blockquote').first().textContent(), secondReply)
  await keyboard('Escape')
  await box.fill('Keep this draft locally')
  await command(2, 2)
  const map = page.locator('.tree-map')
  await map.waitFor()
  const views = native(pid, 'bar').items[2].children.slice(2)
  assert.deepEqual(
    titles(views.slice(0, 4)).map((title) => title.replace(/\s+\(\d\)$/, '')),
    ['Project tree', 'Knowledge graph', 'References', 'Conversation'],
  )
  assert.deepEqual(
    views.filter((item) => item.checked),
    [views[0]],
  )
  await map.click({ button: 'right', position: { x: 10, y: 15 } })
  assert.deepEqual(await popup(), [])
  await page.locator('.tree-node .node-main').first().click({ button: 'right' })
  assert.deepEqual(await popup(1), ['Open in inspector', 'Add subsection…'])
  const root = await page.locator('.tree-root').getAttribute('data-section-id')
  assert.equal(await dialog.locator('select[name=parent]').inputValue(), root)
  await keyboard('Escape')
  await button(page, 'Add section').click()
  await field(dialog, 'Title').fill('Methods and observations')
  await button(dialog, 'Create section').click()
  const inspector = page.locator('.ins-modal')
  await inspector.waitFor()
  await keyboard('Escape')
  await inspector.waitFor({ state: 'hidden' })
  await map.press('Home')
  await page.locator('.tree-root.chosen').waitFor()
  const child = page.locator('.tree-node:not(.tree-root)')
  const childId = await child.getAttribute('data-section-id')
  const tree = page.locator('.tree-space')
  const pose = await tree.getAttribute('style')
  await child.locator('.node-main').click({ button: 'right' })
  await popup(1)
  assert.equal(await dialog.locator('select[name=parent]').inputValue(), childId)
  await keyboard('Escape')
  assert.equal(await tree.getAttribute('style'), pose)
  assert.equal(await page.locator('.tree-node').count(), 2)
  assert.equal(await page.locator('.tree-node.chosen').getAttribute('data-section-id'), root)
  await map.focus()
  await keyboard('Shift+F10')
  assert.equal((await popup(0))[0], 'Open in inspector')
  await button(inspector, 'Edit node').click()
  const motivation = field(inspector, 'Motivation')
  await motivation.fill('Keep the original motivation.')
  await keyboard('Escape')
  await button(dialog, 'Keep editing').waitFor()
  await keyboard('Escape')
  assert.equal(await motivation.inputValue(), 'Keep the original motivation.')
  assert.equal(await motivation.evaluate((el) => el === document.activeElement), true)
  await keyboard('Escape')
  await button(dialog, 'Discard edits').click()
  await keyboard('Escape')
  await inspector.waitFor({ state: 'hidden' })
  await keyboard('Control+k')
  const search = field(dialog, 'Find in project')
  await search.fill('1234')
  await keyboard('Control+b')
  assert.ok(await page.locator('.desktop.expanded').count())
  assert.equal(native(pid, 'bar').items[0].children[1].enabled, false)
  await keyboard('Escape')
  assert.equal(await page.locator('.views [aria-current]').getAttribute('aria-label'), 'Project tree')
  console.log('Passed native tree and answer actions, scope, cancel, discard and keyboard focus.')
  await page.locator('.draft-status').click()
  await dialog.getByText('Keep this draft locally').click()
  assert.equal(await box.inputValue(), 'Keep this draft locally')
  await button(page, 'Show folder').click()
  await button(dialog, 'Open folder').waitFor()
  const projectPath = await dialog.locator('.ws-quote bdi').textContent()
  await button(dialog, 'Copy path').waitFor()
  await checkExplorer('Open folder')
  await keyboard('Escape')
  const dest = path.join(directory, 'Saved results Δ.json')
  command(0, 6)
  await field(dialog, 'New JSON file').fill(dest)
  await button(dialog, 'Export JSON').click()
  const reveal = button(dialog, 'Show in folder')
  await reveal.waitFor()
  const bytes = await readFile(dest, 'utf8')
  assert.ok(!bytes.includes('Keep this draft locally'))
  await checkExplorer('Show in folder', dest)
  await rename(dest, dest + '.moved')
  await reveal.click()
  await dialog.getByRole('alert').filter({ hasText: 'missing' }).waitFor()
  assert.equal(await readFile(dest + '.moved', 'utf8'), bytes)
  await button(dialog, 'Done').click()
  const backup = path.join(directory, 'Backup Δ')
  await mkdir(backup)
  await button(page, 'Back up project').click()
  await field(dialog, 'Destination folder').fill(backup)
  await button(dialog, 'Back up project').click()
  await button(dialog, 'Open folder').waitFor()
  await checkExplorer('Open folder', backup)
  await button(dialog, 'Done').click()
  console.log('Passed unsent draft return, output locations, backup and moved export recovery.')
  const driver = await page.context().newCDPSession(page)
  for (const scale of [1, 1.25, 1.5]) {
    await driver.send('Emulation.setDeviceMetricsOverride', {
      width: 680,
      height: 520,
      deviceScaleFactor: scale,
      mobile: false,
    })
    await button(page, 'Show projects').waitFor()
    assert.ok(await page.locator('.project-title').isVisible())
    assert.ok(await page.locator('.draft-status').isVisible())
    assert.deepEqual(
      await page
        .locator('.appbar,.workspace-status,.ask-box')
        .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className)),
      [],
    )
    await button(page, 'Show projects').click()
    await keyboard('Escape')
    await page.locator('.show-projects:focus').waitFor()
    assert.equal(await box.inputValue(), 'Keep this draft locally')
  }
  await page.screenshot({ path: '.ui-test/desktop-compact.png' })
  await driver.send('Emulation.clearDeviceMetricsOverride')
  await page.locator('.desktop.expanded').waitFor()
  await page.screenshot({ path: '.ui-test/desktop-conversation-layout.png' })
  if (process.argv.includes('--hold-save')) {
    // Hold a real writer on this disposable project until the close guard appears.
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(path.join(projectPath, 'project.sqlite3'))
    try {
      db.exec('BEGIN IMMEDIATE')
      await button(page, 'Save locally').click()
      await page.locator('.workspace-status .saved').filter({ hasText: 'Saving' }).waitFor()
      native(pid, 'close')
      await dialog.getByText(/Waiting for the current operation/).waitFor()
    } finally {
      db.close()
    }
    await dialog.getByText(/You can close the workspace now/).waitFor()
    await button(page, 'Return to workspace').click()
    await page.locator('.workspace-status .saved').filter({ hasText: 'Saved locally' }).waitFor()
    assert.equal(await box.inputValue(), '')
    console.log('Passed close guard during a delayed SQLite save and recovery after completion.')
  } else await box.fill('')
  console.log('Passed compact layout at 100%, 125%, 150% and overlay focus.')
  await backgroundWork(page, pid)
}

async function backgroundWork(page, pid) {
  const box = field(page, 'Your question')
  const work = page.locator('.work-status')
  const saved = page.locator('.workspace-status .saved')
  await box.fill('Keep the search selection intact.')
  await modelTrigger(page, 'Conversation model').click()
  const picker = page.locator('[data-model-picker-content]')
  await button(picker, 'Simulation').click()
  await picker.locator('[data-model-id="Sim Analyst"]').click()
  await button(page, 'Send').click()
  await work.getByText('Running', { exact: true }).waitFor()
  await button(page, 'Project tree').click()
  await page.keyboard.press('Control+k')
  const search = field(page, 'Find in project')
  await search.fill('Compare observations')
  await search.evaluate((el) => el.setSelectionRange(3, 8))
  await work.getByText('Completed', { exact: true }).waitFor()
  assert.equal(await page.locator('.views [aria-current]').getAttribute('aria-label'), 'Project tree')
  assert.deepEqual(
    await search.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd]),
    [true, 3, 8],
  )
  await page.keyboard.press('Escape')
  await button(page, 'Conversation').click()
  await page
    .locator('.answer')
    .getByText(/No model evaluated your question/)
    .waitFor()
  const runs = () =>
    page.evaluate(async () => {
      const { invoke } = window.__TAURI_INTERNALS__
      const [{ id }] = await invoke('list_projects')
      return (await invoke('run_history', { id })).map((r) => [r.state, r.calls])
    })
  assert.deepEqual(await runs(), [['Completed', 1]])
  const draft = 'A draft in a different project.'
  await box.fill(draft)
  await saved.filter({ hasText: 'Project saved locally' }).waitFor()
  await page.keyboard.press('Control+n')
  await page.getByRole('heading', { name: 'What are you working on?', exact: true }).waitFor()
  await page.locator('.conversation.fresh .question-input:focus').waitFor()
  assert.equal(await box.inputValue(), '')
  assert.ok(await work.isVisible())
  // File > Exit must follow the same guard as the window close button.
  native(pid, 'command', 0, 10)
  await button(page, 'Keep editing').click()
  await work.locator('button').click()
  await page.locator('dialog[open] .sim-history').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.draft-status').click()
  await page.locator('dialog[open]').getByText(draft, { exact: true }).click()
  assert.equal(await box.inputValue(), draft)
  await box.fill('')
  assert.deepEqual(await runs(), [['Completed', 1]])
  console.log(
    'Passed background completion, focused search, one call, hidden draft, File > Exit and return to run.',
  )
}
