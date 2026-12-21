import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chooseModel } from '../desktop-conversation.mjs'

export const button = (where, name) => where.getByRole('button', { name, exact: true })

export const field = (where, name) => where.getByRole('textbox', { name, exact: true })

export const invoke = (page, command, args) =>
  page.evaluate(([cmd, data]) => window.__TAURI_INTERNALS__.invoke(cmd, data), [command, args])

export const projects = (page) => invoke(page, 'list_projects')

export const history = (page, id) => invoke(page, 'run_history', { id })

export const box = (page) => field(page, 'Your question')

export const focused = (control) => control.evaluate((el) => el === document.activeElement)

// Enter and move again in the same frame. A pending focus callback would
// redirect subsequent typing to the first field despite the later move.
export async function checkFocusHandoff(trigger, parent, fields) {
  const focus = await trigger.evaluate(
    async (action, [closest, selector]) => {
      const scope = action.closest(closest)
      action.click()
      await Promise.resolve()
      const [first, next] = scope.querySelectorAll(selector)
      const entered = first === document.activeElement
      next.focus()
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      return { entered, stayed: document.activeElement === next }
    },
    [parent, fields],
  )
  assert.deepEqual(focus, { entered: true, stayed: true })
}

export async function narrow(page) {
  const driver = await page.context().newCDPSession(page)
  await driver.send('Emulation.setDeviceMetricsOverride', {
    width: 680,
    height: 520,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await button(page, 'Show projects').waitFor()
  return async () => {
    await driver.send('Emulation.clearDeviceMetricsOverride')
    await driver.detach()
  }
}

export const table = (await readFile('experiments/finite-size/measurements.csv', 'utf8'))
  .trimEnd()
  .replaceAll('\r', '')

export const projectButton = (page, p) => page.locator('.project-list .project').filter({ hasText: p.folder })

export async function selectedRow(page) {
  await page.waitForFunction(() => window.getSelection().toString() === '1.05625')
  assert.deepEqual(
    await page.evaluate(() => {
      const r = getSelection().getRangeAt(0)
      const prefix = document.createRange()
      prefix.selectNodeContents(r.commonAncestorContainer.parentElement.closest('.answer'))
      prefix.setEnd(r.startContainer, r.startOffset)
      return [prefix.toString().length, r.toString()]
    }),
    [106, '1.05625'],
  )
}

export async function seed({ page, bin }, question = 'Rate > 0.1', answer = table) {
  await box(page).fill(question)
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-ask')
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer }))
  await button(page, 'Send').click()
  await page.locator('.answer').first().waitFor()
  return (await projects(page)).at(-1)
}

export async function action(page, query) {
  await page.keyboard.press('Control+k')
  const search = field(page, 'Find in project')
  await search.fill('> ' + query)
  await page.locator('.project-hits button').first().waitFor()
  await search.press('Enter')
}

export async function addPaper(page, p) {
  const before = await invoke(page, 'open_project', { id: p.id })
  const ref = {
    id: crypto.randomUUID(),
    title: 'Measured table',
    kind: 'Reference',
    status: 'Open',
    objective: '',
    citation: 'S. Rivera',
    url: 'https://doi.org/10.1000/fine',
    year: '2025',
    locator: 'Table 2',
    summary: 'Measured 1.05625',
    guidance: '',
    tasks: [],
    comments: [],
    history: [],
    updated: new Date().toISOString(),
  }
  before.document.items.push(ref)
  const saved = await invoke(page, 'save_document', {
    id: p.id,
    revision: before.revision,
    document: before.document,
  })
  await page.keyboard.press('Control+n')
  await projectButton(page, p).click()
  await page.locator('.answer').first().waitFor()
  return { ref, saved }
}
