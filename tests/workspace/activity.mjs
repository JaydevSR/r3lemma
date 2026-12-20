import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chooseModel, excerpt } from '../desktop-conversation.mjs'
import {
  button,
  field,
  invoke,
  projects,
  history,
  box,
  focused,
  projectButton,
  seed,
  action,
} from './controls.mjs'

export async function alerts(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app, 'PRIVATE TITLE')
  const host = await page.evaluate(() => {
    const support = {
      secure: isSecureContext,
      notifications: typeof Notification,
      audio: typeof AudioContext,
    }
    window.deliveries = []
    window.fakePermission = 'denied'
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class {
        static permission = 'default'
        static async requestPermission() {
          return (this.permission = window.fakePermission)
        }
        constructor(title, options) {
          this.title = title
          this.options = options
          window.deliveries.push(this)
        }
        close() {}
      },
    })
    return support
  })
  console.log('Packaged WebView capabilities', host)
  await action(page, 'work alerts')
  const desktop = page.getByLabel('Desktop notifications')
  const events = page.getByLabel('Alert events')
  assert.equal(await desktop.isChecked(), false)
  assert.equal(await page.getByLabel('Sound', { exact: true }).isChecked(), false)
  assert.equal(await events.inputValue(), 'attention')
  await events.selectOption('all')
  if (host.secure) {
    await desktop.click()
    await page.getByText(/Desktop notifications were not allowed/).waitFor()
    await page.evaluate(() => {
      Notification.permission = 'default'
      window.fakePermission = 'granted'
    })
    await events.selectOption('attention')
    await events.selectOption('all')
    await desktop.check()
  }
  await page.keyboard.press('Escape')
  await button(page, 'Conversation model').click()
  const popup = page.locator('[data-model-picker-content]')
  await button(popup, 'Simulation').click()
  await popup.locator('[data-model-id="Sim Analyst"]').click()
  await box(page).fill('PRIVATE QUESTION')
  await button(page, 'Send').click()
  await page.locator('.attempt[data-state="Working"]').waitFor()
  await page.keyboard.press('Control+n')
  await box(page).fill('Typing in another workspace')
  await page
    .locator('[data-run-alert]')
    .getByText(/Work finished and was saved/)
    .waitFor()
  assert.equal(await box(page).inputValue(), 'Typing in another workspace')
  assert.ok(await focused(box(page)))
  const notices = await page.evaluate(() => window.deliveries.map((n) => [n.title, n.options.body]))
  if (host.secure) {
    assert.deepEqual(notices, [['r3lemma', 'Work finished and was saved.']])
    await page.evaluate(() => window.deliveries[0].onclick())
  } else await page.locator('.work-status button').click()
  await page.locator('dialog .sim-history').waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+n')
  assert.equal(await box(page).inputValue(), 'Typing in another workspace')
  await box(page).fill('')
  await quit()
  const next = (await launch()).page
  await projectButton(next, p).click()
  await next.locator('.answer').first().waitFor()
  assert.equal(await next.locator('[data-run-alert]').textContent(), '')
  assert.equal((await history(next, p.id)).length, 2)
  await quit()
  console.log(
    'Passed opt-in channels, denied permission fallback, private completion, uninterrupted editing, target follow and historical silence.',
  )
}

export async function usage(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const project = await seed(app)
  const before = await history(page, project.id)
  await action(page, 'project usage')
  const report = page.locator('.project-usage')
  await report.waitFor()
  const role = report.getByRole('combobox', { name: 'Request role' })
  await role.selectOption('conversation')
  await report.getByRole('combobox', { name: 'Group by' }).selectOption('day')
  const row = report.locator('.usage-attempt')
  assert.equal(await row.count(), 1)
  assert.match(await row.textContent(), /ui-ask/)
  assert.match(await report.textContent(), /of 1 provider launches/)
  await row.click()
  await page.locator('.sim-output').waitFor()
  assert.equal(await page.locator('.sim-history select').first().inputValue(), before[0].id)
  await button(page, 'Project usage').click()
  assert.equal(await role.inputValue(), 'conversation')
  assert.equal(await report.getByRole('combobox', { name: 'Group by' }).inputValue(), 'day')
  await page.keyboard.press('Escape')
  assert.deepEqual(await history(page, project.id), before)
  await quit()
  console.log('Passed offline project usage, exact attempt return, retained filters and zero extra launches.')
}

export async function first(launch, quit) {
  const missing = await launch(true, true)
  const ask = 'Do these rows need a correction?'
  async function guide(page) {
    await button(page, 'Ways to start').click()
    return page.getByRole('dialog', { name: 'Ways to start' })
  }
  async function codex(page) {
    const dialog = await guide(page)
    await button(dialog, 'Connect a model').click()
    await dialog.getByRole('combobox').selectOption('codex')
    return dialog
  }
  const offline = missing.page
  assert.ok(await button(offline, 'Park draft').isDisabled())
  await box(offline).fill(ask)
  assert.ok(await button(offline, 'Park draft').isEnabled())
  await excerpt(offline, 'Excerpt', 'Independent text')
  const absent = await codex(offline)
  await absent.getByText(/^Unavailable/).waitFor()
  await button(absent, 'Try an example').click()
  await button(offline, 'Change 1.05625 to 1.06000').click()
  await offline.getByText('One linked sentence needs review').waitFor()
  await button(offline, 'Back to my question').click()
  assert.deepEqual(await projects(offline), [])
  assert.equal(await box(offline).inputValue(), ask)
  await button(await guide(offline), 'Use my agent').click()
  assert.match(await field(offline, 'Text to copy').inputValue(), /Independent text/)
  await button(offline, 'Copy text').click()
  await button(offline, 'Paste answer').click()
  await field(offline, 'External answer').fill('My agent suggests a correction.')
  await button(offline, 'Save exchange').click()
  await offline.getByText('Externally supplied', { exact: true }).waitFor()
  assert.deepEqual(await history(offline, (await projects(offline))[0].id), [])
  await offline.keyboard.press('Control+n')
  await box(offline).fill('Local question')
  await button(offline, 'Save locally').click()
  await offline.locator('.turn').getByText('Local question', { exact: true }).waitFor()
  await quit()

  const { page, bin } = await launch(true)
  const calls = () => readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')
  const before = await calls()
  const begin = Date.now()
  await box(page).fill(ask)
  await excerpt(page, 'Keep this', 'Attached before setup')
  const dialog = await codex(page)
  await dialog.getByText(/^Detected/).waitFor()
  await button(dialog, 'Check sign-in').click()
  await dialog.getByText(/^Signed out/).waitFor()
  await button(dialog, 'Open Codex CLI settings').click()
  await page.getByRole('dialog', { name: 'Provider settings' }).waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await box(page).inputValue(), ask)
  await writeFile(path.join(bin, 'codex.signed-in'), '')
  await codex(page)
  await button(dialog, 'Check sign-in').click()
  await dialog.getByText(/^Ready/).waitFor()
  await dialog.getByRole('button', { name: /^Choose / }).click()
  assert.equal(await calls(), before)
  await chooseModel(page, 'ui-ask')
  const q = box(page)
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  const start = await q.boundingBox()
  await q.fill('')
  assert.equal(await page.locator('.request-size').count(), 0)
  assert.ok(Math.abs((await q.boundingBox()).y - start.y) < 2)
  await q.fill(ask)
  await page.locator('.request-size meter').waitFor({ state: 'attached' })
  assert.ok(Math.abs((await q.boundingBox()).y - start.y) < 2)
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer: 'Inspect the second row.' }))
  const send = Date.now()
  await button(page, 'Send').click()
  await page.locator('.answer').first().waitFor()
  const received = Date.now()
  assert.match(await readFile(path.join(bin, 'ui-ask.txt'), 'utf8'), /Attached before setup/)
  assert.equal((await calls()).slice(before.length).trim(), 'ui-ask')
  await invoke(page, 'provider_account', { provider: 'codex', action: 'logout' })
  await quit()
  console.log(
    'Passed optional first answer, absent, signed out and ready. Scripted setup and draft ms',
    send - begin,
    'Send to visible fake reply ms',
    received - send,
  )
}
