import { modelTrigger } from '../model-picker.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, unlink } from 'node:fs/promises'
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
  narrow,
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
  await modelTrigger(page, 'Conversation model').click()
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

export async function runDelivery(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app, 'PRIVATE-MATERIAL-8012', 'A local record with an unknown token count.')
  const press = (label) => button(page, label).press('Enter')
  const escape = () => page.keyboard.press('Escape')
  const calls = () => readFile(path.join(bin, 'calls.log'), 'utf8')
  const before = await calls()
  const draft = box(page)
  const model = 'ui-usage-partial'
  const note = 'The first value is exactly zero.'
  const gate = path.join(bin, 'usage-released')
  await writeFile(path.join(bin, model + '.json'), JSON.stringify({ answer: note }))
  await chooseModel(page, model, 'Claude Code')
  await draft.fill('Which values did the provider report?')
  const { DatabaseSync } = await import('node:sqlite')
  function project(sql) {
    const db = new DatabaseSync(path.join(p.folder, 'project.sqlite3'))
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  project(
    "CREATE TRIGGER reject_run_save BEFORE UPDATE ON work_runs WHEN json_extract(NEW.record,'$.state')='Completed' BEGIN SELECT RAISE(ABORT,'PRIVATE-DISK-MESSAGE'); END",
  )
  await page.locator('.request-size [data-used]').waitFor()
  await press('Send')
  await button(page, 'Stop').waitFor()
  await press('Project tree')
  await press('Edit question')
  await field(page, 'Research question').waitFor()
  await writeFile(gate, '')
  const status = page.locator('.work-status')
  await status
    .locator('strong')
    .filter({ hasText: /^Reply received$/ })
    .waitFor()
  await unlink(gate)
  assert.equal((await history(page, p.id))[0].state, 'Working')
  const single = await calls()
  assert.deepEqual(single.slice(before.length).trim().split(/\s+/), [model])
  await escape()
  await status.getByText('Retry save', { exact: true }).waitFor()
  assert.doesNotMatch(await status.evaluate((el) => el.outerHTML), /PRIVATE-|Which values|Claude|usage-partial/)
  const restore = await narrow(page)
  await press('Run history')
  const panel = page.locator('.sim-history')
  const output = panel.locator('.sim-output')
  const step = (label) => button(panel, label).press('Enter')
  await panel.getByText('Reply not saved', { exact: true }).waitFor()
  await panel.getByText(/Retrying the local save/).waitFor()
  const request = field(panel, 'Recorded request')
  assert.equal(await request.inputValue(), await readFile(path.join(bin, model + '.txt'), 'utf8'))
  project('DROP TRIGGER reject_run_save')
  await button(panel, 'Retry saving reply').evaluate((el) => {
    el.click()
    el.click()
  })
  await panel.getByText(/Recovered the local save for call 1/).waitFor()
  await panel.locator('.sim-progress').getByText('Completed', { exact: true }).waitFor()
  assert.equal(await output.locator('.sim-result').innerText(), note)
  assert.equal(await calls(), single)
  assert.match(await output.innerText(), /0 input tokens · Unknown output tokens/)
  const snapshot = await history(page, p.id)
  assert.equal(snapshot.length, 2)
  assert.equal(snapshot[0].attempts[0].usage.input, 0)
  assert.equal(snapshot[0].attempts[0].usage.output, null)
  await step('All runs · 2')
  const runRows = panel.locator('.sim-runs button')
  assert.equal(await runRows.count(), 2)
  const names = await runRows.allTextContents()
  for (let i = 0; i < 2; i++) assert.ok(names[i].includes(snapshot[i].id.slice(0, 8)))
  await runRows.last().press('Enter')
  await panel.locator('.sim-entries button:focus').waitFor()
  assert.equal(await request.inputValue(), snapshot[1].attempts[0].request.text)
  await output
    .getByText(/Usage unavailable · No provider report/)
    .first()
    .waitFor()
  await step('Project usage')
  const report = panel.locator('.project-usage')
  const totals = report.locator('.usage-body > .token-fields')
  await totals.waitFor()
  const metric = (name) => totals.locator('div').filter({ hasText: name })
  assert.equal(await metric('Input').locator('strong').innerText(), '0')
  assert.equal(await metric('Output').locator('strong').innerText(), 'Unknown')
  assert.equal(await metric('Cache read').locator('strong').innerText(), '0')
  assert.match(await metric('Input').innerText(), /Partial · 1\/2/)
  const target = report.getByRole('combobox', { name: 'Destination' })
  const selected = await target.locator('option').filter({ hasText: model }).getAttribute('value')
  await target.selectOption(selected)
  await report.getByRole('combobox', { name: 'Group by' }).selectOption('role')
  assert.match(await metric('Input').innerText(), /Reported · 1\/1/)
  await report.locator('.usage-attempt').press('Enter')
  await panel.locator('.sim-entries button:focus').waitFor()
  assert.equal(await request.inputValue(), snapshot[0].attempts[0].request.text)
  await step('Project usage')
  await panel.locator('.usage-attempt:focus').waitFor()
  assert.equal(await target.inputValue(), selected)
  assert.equal(await report.getByRole('combobox', { name: 'Group by' }).inputValue(), 'role')
  assert.equal(await calls(), single)
  assert.deepEqual(await history(page, p.id), snapshot)
  await escape()
  await restore()
  await press('Conversation')
  await chooseModel(page, 'ui-slow')
  await draft.fill('PRIVATE-ACTIVE-QUESTION')
  await page.locator('.request-size [data-used]').waitFor()
  await press('Send')
  await button(page, 'Stop').waitFor()
  await page.keyboard.press('Control+n')
  await draft.fill('Keep this other draft')
  await draft.evaluate((el) => el.setSelectionRange(2, 7))
  const stop = button(status, 'Stop active run')
  await stop.waitFor()
  const spinner = status.locator('.spin')
  await spinner.waitFor()
  for (const reducedMotion of ['no-preference', 'reduce', 'no-preference']) {
    await page.emulateMedia({ reducedMotion })
    await page.waitForFunction((running) => {
      const icon = document.querySelector('.work-status .spin')
      return icon && icon.getAnimations().length === Number(running)
    }, reducedMotion === 'no-preference')
    assert.equal(await stop.isEnabled(), true)
    assert.equal(await spinner.isVisible(), true)
  }
  await page.emulateMedia({ reducedMotion: null })
  assert.doesNotMatch(await page.locator('#send-busy').innerText(), /PRIVATE-|ui-slow|Claude|Codex/)
  assert.doesNotMatch(await status.evaluate((el) => el.outerHTML), /PRIVATE-|ui-slow|Claude|Codex/)
  await stop.evaluate((el) => {
    el.click()
    el.click()
  })
  await status.getByText('Stopped', { exact: true }).waitFor()
  assert.equal((await history(page, p.id))[0].state, 'Stopped')
  assert.equal(await draft.inputValue(), 'Keep this other draft')
  assert.deepEqual(await draft.evaluate((el) => [el.selectionStart, el.selectionEnd]), [2, 7])
  await draft.fill('')
  await quit()
  console.log(
    'Passed background Stop, live reduced motion, private status, receipt before local commit, save-only retry, exact run and focus return, partial reporting, zero and unknown usage.',
  )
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
  await button(offline, 'Question actions').click()
  assert.ok(await button(offline, 'Park draft').isDisabled())
  await offline.keyboard.press('Escape')
  await box(offline).fill(ask)
  await button(offline, 'Question actions').click()
  assert.ok(await button(offline, 'Park draft').isEnabled())
  await offline.keyboard.press('Escape')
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
  await composerAction(offline, 'Paste answer')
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
