import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import {
  button,
  field,
  invoke,
  projects,
  history,
  box,
  focused,
  narrow,
  projectButton,
  seed,
  action,
} from './controls.mjs'

export async function personal(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  await box(page).fill('Use defaults without losing this')
  const role = (id, role, choice) => invoke(page, 'set_role', { id, role, choice })
  await writeFile(
    path.join(app.bin, 'ui-codex-worker.json'),
    JSON.stringify({ answer: 'Multiline entry accepted.' }),
  )
  await role('', 'default', 'codex:ui-codex-worker')
  await role(p.id, 'investigation', 'codex:ui-ask')
  await action(page, 'larger text')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const size = dialog.getByLabel('Reading size')
  await size.waitFor()
  assert.ok(await focused(size))
  await size.selectOption('22')
  await dialog.getByLabel('Column width').selectOption('560')
  await dialog.getByLabel('Stronger contrast').check()
  const font = () => page.locator('.answer').evaluate((el) => getComputedStyle(el).fontSize)
  assert.equal(await font(), '15px')
  await button(dialog, 'Apply reading').click()
  assert.equal(await font(), '22px')
  await page.keyboard.press('Escape')
  await button(page, 'Use defaults').click()
  await page.getByText('· Project · Investigation', { exact: true }).waitFor()
  assert.equal(await box(page).inputValue(), 'Use defaults without losing this')
  await role(p.id, 'investigation', null)
  await button(page, 'Settings').click()
  await dialog.getByRole('searchbox').fill('send shortcut')
  await dialog.getByRole('searchbox').press('Enter')
  await dialog.getByLabel('Send shortcut').selectOption('multiline')
  await page.keyboard.press('Escape')
  await page.getByText('· This computer · All roles', { exact: true }).waitFor()
  await box(page).fill('a\nb')
  await box(page).press('End')
  await box(page).press('Enter')
  assert.equal(await box(page).inputValue(), 'a\nb\n')
  assert.equal(await button(page, 'Send').getAttribute('aria-keyshortcuts'), 'Control+Enter')
  await box(page).fill('One line')
  await box(page).press('Shift+Enter')
  assert.equal(await box(page).inputValue(), 'One line\n')
  await action(page, 'send shortcut')
  await dialog.getByLabel('Send shortcut').selectOption('modifier')
  await page.keyboard.press('Escape')
  await box(page).fill('One line')
  await box(page).press('Enter')
  assert.equal(await box(page).inputValue(), 'One line\n')
  assert.equal((await history(page, p.id)).length, 1)
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await box(page).press('Control+Enter')
  await page.locator('.attempt[data-state="Completed"]').nth(1).waitFor()
  assert.equal((await history(page, p.id)).length, 2)
  await role(p.id, 'default', 'Simulation')
  await quit()
  const next = await launch()
  await projectButton(next.page, p).click()
  await next.page.getByText(/Simulation preference/).waitFor()
  assert.equal(await button(next.page, 'Send').count(), 0)
  assert.equal(
    await next.page
      .locator('.answer')
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    '22px',
  )
  const wide = await narrow(next.page)
  await action(next.page, 'larger text')
  await button(next.page, 'Reset reading').click()
  await next.page.keyboard.press('Escape')
  assert.equal(
    await next.page
      .locator('.answer')
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    '15px',
  )
  await wide()
  console.log(
    'Passed settings search, role precedence and reset, simulated fallback, multiline keys, one explicit launch, reading preview, persistence and narrow reset.',
  )
  await quit()
}

export async function shelf(launch, quit) {
  const app = await launch(true)
  const { page, data } = app
  const p = await seed(app, 'Version of paper')
  const baseline = await invoke(page, 'open_project', { id: p.id })
  const edit = (page, p) =>
    projectButton(page, p)
      .locator('..')
      .getByRole('button', { name: /Organize/ })
  const scope = (page) => page.getByRole('combobox', { name: 'Project list' })
  await box(page).fill('Unsaved paper')
  await edit(page, p).click()
  await field(page, 'Display label').fill('Personal label')
  await button(page, 'Save label').click()
  await edit(page, p).click()
  await button(page, 'Pin project').click()
  await scope(page).selectOption('Pinned')
  await edit(page, p).click()
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === 'r3lemma.projects') {
        Storage.prototype.setItem = write
        throw new DOMException('Full', 'QuotaExceededError')
      }
      return write.call(this, k, v)
    }
  })
  await button(page, 'Archive project').click()
  await button(page, 'Retry organization').waitFor()
  assert.equal(await projectButton(page, p).count(), 1)
  await button(page, 'Retry organization').click()
  assert.equal(await projectButton(page, p).count(), 0)
  assert.equal(await box(page).inputValue(), 'Unsaved paper')
  await button(page, 'Undo organization').click()
  await edit(page, p).click()
  await button(page, 'Archive project').click()
  await scope(page).selectOption('Archived')
  assert.match(await projectButton(page, p).textContent(), /Personal label/)
  assert.deepEqual(await invoke(page, 'open_project', { id: p.id }), baseline)
  await box(page).fill('')
  const source = path.join(data, 'backup'),
    folder = path.join(data, 'copy')
  await mkdir(source)
  await mkdir(folder)
  await invoke(page, 'backup_project', { id: p.id, folder: source })
  const copy = await invoke(page, 'restore_project', { source, folder })
  const destination = path.join(data, 'paper.json')
  await invoke(page, 'export_project', { id: p.id, destination })
  assert.doesNotMatch(await readFile(destination, 'utf8'), /Personal label|pinned|archived/)
  await quit()
  const moved = path.join(data, 'moved-project')
  await rename(p.folder, moved)
  const second = (await launch()).page
  assert.doesNotMatch(await projectButton(second, copy).textContent(), /Personal label/)
  await scope(second).selectOption('Archived')
  await projectButton(second, p).click()
  const locate = second.getByRole('dialog', { name: 'Locate project' })
  await locate.getByRole('textbox').fill(moved)
  await button(locate, 'Locate project').click()
  const relocated = { ...p, folder: moved }
  await edit(second, relocated).click()
  assert.equal(await field(second, 'Display label').inputValue(), 'Personal label')
  await button(second, 'Restore project').click()
  await scope(second).selectOption('Pinned')
  await projectButton(second, relocated).waitFor()
  await scope(second).selectOption('Recent')
  assert.equal(await projectButton(second, copy).count(), 0)
  assert.equal(await projectButton(second, relocated).count(), 1)
  await quit()
  console.log(
    'Passed same-title restore, relocation, private label and pin, archive, undo, failed write and retry, pending draft and unchanged document.',
  )
}

export async function layout(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(
    app,
    'A long version of a project title that still needs a disambiguating folder for this manuscript',
  )
  await box(page).fill('Working on a manuscript')
  await action(page, 'density')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  await dialog.getByLabel('Row density').selectOption('compact')
  await dialog.getByLabel('Show folders').uncheck()
  await dialog.getByLabel('Import project').press('Space')
  await dialog.getByLabel('Remember last view').check()
  await page.keyboard.press('Escape')
  const rows = page.locator('.project-list')
  assert.equal(await rows.getAttribute('data-compact'), 'true')
  assert.equal(await rows.locator('.project small').count(), 0)
  assert.ok((await rows.locator('.project').getAttribute('aria-label')).includes(p.folder))
  assert.equal(await button(page, 'Import project').isVisible(), false)
  const more = page.getByText('More commands', { exact: true })
  await more.press('Enter')
  await button(page, 'Import project').waitFor()
  await more.press('Enter')
  const divider = page.getByRole('separator', { name: 'Projects pane width' })
  const failWrite = (key) =>
    page.evaluate((key) => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) {
        if (key === k) {
          Storage.prototype.setItem = original
          throw new DOMException('Full', 'QuotaExceededError')
        }
        return original.call(this, k, v)
      }
    }, key)
  const warning = page.locator('.preference-warning')
  await failWrite('projects-collapsed')
  await page.keyboard.press('Control+b')
  await warning.getByText(/this window/).waitFor()
  await button(page, 'Show projects').click()
  await warning.waitFor({ state: 'hidden' })
  const appearance = page.getByLabel('Appearance', { exact: true })
  const previous = await appearance.inputValue()
  await failWrite('r3lemma.display')
  await appearance.selectOption(previous === 'light' ? 'dark' : 'light')
  await warning.getByText(/previous choice/).waitFor()
  assert.equal(await appearance.inputValue(), previous)
  await button(warning, 'Dismiss').click()
  await failWrite('r3lemma.display')
  await divider.press('ArrowRight')
  await warning.getByText(/previous choice/).waitFor()
  assert.equal(await divider.getAttribute('aria-valuenow'), '240')
  assert.equal(await box(page).inputValue(), 'Working on a manuscript')
  await divider.press('ArrowRight')
  await warning.waitFor({ state: 'hidden' })
  assert.equal(await divider.getAttribute('aria-valuenow'), '250')
  const wide = await narrow(page)
  await button(page, 'Show projects').click()
  await page.keyboard.press('Escape')
  await wide()
  await divider.waitFor()
  assert.equal(await divider.getAttribute('aria-valuenow'), '250')
  assert.equal(await box(page).inputValue(), 'Working on a manuscript')
  await box(page).fill('')
  await button(page, 'Project tree').click()
  await page.locator('.tree-map').waitFor()
  await page.keyboard.press('Control+n')
  await box(page).fill('Another paper')
  await button(page, 'Save locally').click()
  await page.locator('.turn').waitFor()
  const q = (await projects(page)).at(-1)
  await button(page, 'References').click()
  await page.locator('.project-list .project').first().click()
  await page.locator('.tree-map').waitFor()
  await action(page, 'density')
  await button(dialog, 'Reset sidebar').press('Enter')
  assert.equal(await dialog.getByLabel('Remember last view').isChecked(), true)
  await page.keyboard.press('Escape')
  await projectButton(page, q).click()
  await page.locator('.turn').waitFor()
  assert.equal(await divider.getAttribute('aria-valuenow'), '240')
  await quit()
  const next = (await launch()).page
  await projectButton(next, p).click()
  await next.locator('.tree-map').waitFor()
  await projectButton(next, q).click()
  await next.locator('.turn').waitFor()
  await next.evaluate(
    (id) => localStorage.setItem('r3lemma.reopen', JSON.stringify({ [id]: { tab: 0, target: 'removed' } })),
    p.id,
  )
  await quit()
  const last = (await launch()).page
  await projectButton(last, p).click()
  await last.locator('.answer').waitFor()
  assert.equal((await history(last, p.id)).length, 1)
  assert.equal(await last.getByRole('dialog').count(), 0)
  await quit()
  console.log(
    'Passed sidebar and appearance save failures, retry, resizing, overlay, draft, last view by project, restart and missing target.',
  )
}

export async function presets(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  await box(page).fill('My unsent working draft')
  await page.locator('.rendered-request').waitFor({ state: 'attached' })
  const before = await page.locator('.rendered-request').textContent()
  const key = await button(page, 'Send').getAttribute('aria-keyshortcuts')
  const preset = (page) => page.getByLabel('Display preset', { exact: true })
  const name = (page) => field(page, 'Preset name')
  const contrast = (page) => page.locator('.desktop').getAttribute('data-contrast')
  await action(page, 'display presets')
  await preset(page).selectOption('Review')
  await button(page, 'Preview layout').click()
  assert.equal(await contrast(page), 'true')
  await button(page, 'Cancel layout preview').click()
  assert.ok(await focused(button(page, 'Preview layout')))
  assert.equal(await contrast(page), 'false')
  await name(page).fill('Lab')
  await button(page, 'Save current view').click()
  assert.equal(await preset(page).inputValue(), 'Lab')
  await page.keyboard.press('Escape')
  const wide = await narrow(page)
  await action(page, 'display presets')
  await preset(page).selectOption('Review')
  await button(page, 'Apply preset').press('Enter')
  await page.keyboard.press('Escape')
  assert.equal(await contrast(page), 'true')
  assert.equal(await box(page).inputValue(), 'My unsent working draft')
  assert.equal(await button(page, 'Send').getAttribute('aria-keyshortcuts'), key)
  assert.equal(await page.locator('.rendered-request').textContent(), before)
  await wide()
  assert.equal(
    await page.getByRole('separator', { name: 'Projects pane width' }).getAttribute('aria-valuenow'),
    '300',
  )
  await box(page).fill('')
  await quit()
  const next = (await launch()).page
  await projectButton(next, p).click()
  await next.locator('.answer').waitFor()
  assert.equal(await contrast(next), 'true')
  await action(next, 'display presets')
  await preset(next).selectOption('Lab')
  await name(next).fill('Copy')
  await button(next, 'Duplicate preset').click()
  await name(next).fill('reading')
  await button(next, 'Rename preset').click()
  await next.getByText(/already uses this name/).waitFor()
  await name(next).fill('Paper')
  await button(next, 'Rename preset').click()
  assert.equal(await preset(next).inputValue(), 'Paper')
  await button(next, 'Delete preset').click()
  assert.equal(await preset(next).locator('option[value=Paper]').count(), 0)
  await preset(next).selectOption('Lab')
  await button(next, 'Apply preset').click()
  assert.equal(await contrast(next), 'false')
  await next.keyboard.press('Escape')
  assert.equal((await history(next, p.id)).length, 1)
  await quit()
  console.log(
    'Passed reversible preview, focus, narrow apply, exact request, shortcuts, saved preset, duplication, name collision, rename and delete.',
  )
}

export async function portable(launch, quit) {
  const app = await launch(true)
  const { page, data } = app
  await seed(app, 'PRIVATE TITLE', 'PRIVATE MODEL ANSWER')
  await box(page).fill('PRIVATE DRAFT')
  const file = path.join(data, 'Lab.json')
  const preset = (p) => p.getByLabel('Display preset', { exact: true })
  const contrast = (p) => p.locator('.desktop').getAttribute('data-contrast')
  await action(page, 'display presets')
  await preset(page).selectOption('Review')
  await field(page, 'Preset name').fill('Lab')
  await button(page, 'Duplicate preset').click()
  const exportPage = async () => {
    await button(page, 'Export preset').click()
    await field(page, 'Output JSON file').fill(file)
  }
  await exportPage()
  await button(page, 'Cancel export').click()
  await assert.rejects(readFile(file, 'utf8'))
  await exportPage()
  const preview = await page.locator('.setting-content pre').textContent()
  await button(page, 'Save preset file').click()
  await page.getByText('Preset exported.').waitFor()
  const json = await readFile(file, 'utf8')
  const raw = JSON.parse(json)
  assert.deepEqual(JSON.parse(preview), raw)
  assert.equal(raw.name, 'Lab')
  assert.equal(raw.values.contrast, true)
  assert.doesNotMatch(json, /PRIVATE|ui-ask|workspace-|codex|alert|send|access|grant|command/)
  assert.deepEqual(Object.keys(raw.values).sort(), [
    'compact',
    'contrast',
    'folders',
    'more',
    'pane',
    'size',
    'theme',
    'version',
    'width',
  ])
  await exportPage()
  await button(page, 'Save preset file').click()
  await page.getByText(/Choose a new file name/).waitFor()
  assert.equal(await readFile(file, 'utf8'), json)
  await page.keyboard.press('Escape')
  assert.equal(await box(page).inputValue(), 'PRIVATE DRAFT')
  await box(page).fill('')
  await quit()

  const { page: q, data: folder } = await launch(true)
  await box(q).fill('Second window draft')
  const restore = await narrow(q)
  await q.keyboard.press('Control+k')
  await field(q, 'Find actions').fill('display presets')
  await q.locator('.project-hits button').first().waitFor()
  await field(q, 'Find actions').press('Enter')
  await button(q, 'Import preset').click()
  const pathField = field(q, 'Preset JSON file')
  const inspect = async (f = file) => {
    await pathField.fill(f)
    await button(q, 'Inspect preset').click()
  }
  const broken = path.join(folder, 'bad.json')
  for (const value of [
    { ...raw, version: 2 },
    { ...raw, values: { ...raw.values, pane: 481 } },
    { ...raw, command: 'PRIVATE' },
    { ...raw, values: { ...raw.values, theme: '<script>' } },
    { ...raw, values: { ...raw.values, more: ['run'] } },
    { ...raw, name: 'C:/notes' },
    'X'.repeat(4100),
  ]) {
    await writeFile(broken, JSON.stringify(value))
    await inspect(broken)
    await q.locator('.setting-content [role=alert]').waitFor()
    assert.equal(await button(q, 'Preview imported layout').count(), 0)
    assert.equal(await contrast(q), 'false')
  }
  await inspect()
  await button(q, 'Preview imported layout').click()
  assert.equal(await contrast(q), 'true')
  await button(q, 'Cancel import').click()
  assert.equal(await contrast(q), 'false')
  assert.equal(await preset(q).locator('option[value=Lab]').count(), 0)
  await button(q, 'Import preset').click()
  await inspect()
  await field(q, 'Name for this computer').fill('Reading')
  assert.equal(await button(q, 'Store preset').isDisabled(), true)
  await field(q, 'Name for this computer').fill('Lab')
  await button(q, 'Store preset').click()
  assert.equal(await preset(q).inputValue(), 'Lab')
  assert.equal(await contrast(q), 'false')
  await button(q, 'Import preset').click()
  await inspect()
  await button(q, 'Replace personal preset').waitFor()
  await button(q, 'Apply display only').click()
  assert.equal(await contrast(q), 'true')
  await button(q, 'Reset display to defaults').click()
  assert.equal(await contrast(q), 'false')
  await q.keyboard.press('Escape')
  await restore()
  assert.equal(await box(q).inputValue(), 'Second window draft')
  await box(q).fill('')
  await quit()
  console.log(
    'Passed display-only file export, no clobber, independent narrow profile, invalid values, preview, naming and separate store/apply.',
  )
}

export async function readingPreview(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const sample = page.locator('.reading-preview')
  const answer = page.locator('.turn .answer').first()
  const original = await answer.evaluate((el) => [getComputedStyle(el).fontSize, el.innerText, el.offsetWidth])
  const stored = () => page.evaluate(() => localStorage.getItem('r3lemma.display'))
  const saved = await stored()
  await button(page, 'Settings').click()
  const search = page.getByRole('searchbox', { name: 'Search settings' })
  assert.ok(await focused(search))
  await search.fill('nowhere-]')
  await page.getByText('No matching settings.').waitFor()
  await search.press('Escape')
  assert.equal(await search.inputValue(), '')
  await search.fill('larger text')
  await search.dispatchEvent('compositionstart')
  await search.press('Enter')
  assert.equal(await sample.count(), 0)
  await search.dispatchEvent('compositionend')
  await search.press('Enter')
  const size = page.getByLabel('Reading size')
  const width = page.getByLabel('Column width')
  const contrast = page.getByLabel('Stronger contrast')
  await size.waitFor()
  assert.ok(await focused(size))
  for (const n of [13, 15, 17, 19, 22]) {
    await size.selectOption(String(n))
    assert.equal(await sample.evaluate((el) => getComputedStyle(el).fontSize), n + 'px')
  }
  for (const n of [720, 900, 1200, 560]) {
    await width.selectOption(String(n))
    assert.equal(await sample.locator('> div').evaluate((el) => getComputedStyle(el).maxWidth), n + 'px')
  }
  await contrast.check()
  assert.ok(
    await sample.evaluate(
      (el) => el.dataset.contrast === 'true' && document.documentElement.dataset.contrast !== 'true',
    ),
  )
  assert.deepEqual(
    await answer.evaluate((el) => [getComputedStyle(el).fontSize, el.innerText, el.offsetWidth]),
    original,
  )
  const sensor = await page.context().newCDPSession(page)
  const resize = async (width) =>
    sensor.send('Emulation.setDeviceMetricsOverride', { width, height: 520, mobile: false, deviceScaleFactor: 1 })
  await resize(680)
  const actions = async () => {
    assert.ok(
      await page.locator('.reading-options .ws-actions button').evaluateAll(
        (all) =>
          all.length === 3 &&
          all.every((el) => {
            const r = el.getBoundingClientRect()
            return (
              r.bottom <= innerHeight &&
              r.left >= 0 &&
              r.right <= innerWidth &&
              el.contains(document.elementFromPoint(r.x + 5, r.bottom - 4))
            )
          }),
      ),
    )
  }
  await actions()
  await page.keyboard.press('Tab')
  assert.ok(await focused(sample))
  await sample.press('End')
  await page.waitForFunction(() => document.querySelector('.reading-preview').scrollTop > 0)
  await sample.press('Tab')
  assert.ok(await focused(sample.locator('p')))
  await page.keyboard.press('Tab')
  assert.ok(await focused(sample.locator('pre')))
  await page.keyboard.press('Tab')
  assert.ok(await focused(button(page, 'Reset reading')))
  await actions()
  await button(page, 'Cancel preview').press('Enter')
  assert.equal(await size.inputValue(), '15')
  assert.equal(await width.inputValue(), '720')
  assert.equal(await contrast.isChecked(), false)
  await page.evaluate(() => {
    window.savedWrite = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'r3lemma.display') throw new DOMException('Full', 'QuotaExceededError')
      return window.savedWrite.call(this, key, value)
    }
  })
  await size.selectOption('22')
  await button(page, 'Apply reading').click()
  await page.getByText(/Could not save this preference/).waitFor()
  await actions()
  assert.equal(await stored(), saved)
  assert.equal(await answer.evaluate((el) => getComputedStyle(el).fontSize), original[0])
  await page.evaluate(() => {
    Storage.prototype.setItem = window.savedWrite
  })
  await button(page, 'Back to settings').click()
  await search.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search settings')
  await search.press('Escape')
  await sensor.detach()
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed preview scope, five text sizes, four widths, IME, empty search, keyboard sample scroll, fixed 680 × 520 footer, Cancel and failed Apply.',
  )
}
