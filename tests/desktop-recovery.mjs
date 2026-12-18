import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const first = 'Prepare a concise abstract'
const second = 'Verify the two differences'
const third = 'Write a sentence for the results section'
const partial = ['Completed', 'Completed', 'Interrupted', 'Not started']

function controls(page) {
  const modal = page.locator('dialog[open]')
  const button = (name, where = page) => where.getByRole('button', { name, exact: true })
  const field = (name) => modal.getByRole('textbox', { name, exact: true })
  const click = (name, where) => button(name, where).click()
  const escape = () => page.keyboard.press('Escape')
  const chooser = modal.getByRole('combobox', { name: 'Simulation', exact: true })
  const entries = modal.locator('.sim-entries button')
  const progress = modal.locator('.sim-progress')
  const retry = (title) => modal.getByRole('checkbox', { name: 'Retry ' + title, exact: true })
  async function checkRun(state, calls, states) {
    await progress.getByText(state, { exact: true }).waitFor()
    await progress.getByText(calls + ' calls', { exact: true }).waitFor({ timeout: 20000 })
    assert.deepEqual(await entries.locator('[data-state]').allTextContents(), states)
  }
  async function result(title) {
    await entries.filter({ hasText: title }).click()
    return modal.locator('.sim-result').filter({ hasText: title }).textContent()
  }
  async function launch(count, scenario) {
    await click('Review batch · ' + count)
    await page.getByLabel('Assignment mode').selectOption('Automatic')
    await modal.locator('.sim-options > summary').click()
    await modal.getByRole('combobox', { name: 'Simulated response', exact: true }).selectOption(scenario)
    await modal.getByRole('button', { name: /^(Save preview|Refresh saved preview)$/ }).click()
    await click('Start batch')
  }
  async function startThree(source, folder) {
    await mkdir(folder)
    await click('Import project')
    await field('Project or workspace JSON').fill(source)
    await click('Preview import', modal)
    await field('Destination folder').fill(folder)
    await click('Import project', modal)
    await launch(3, 'delayed')
    await checkRun('Working', 3, ['Completed', 'Completed', 'Working', 'Waiting'])
    return { folder, runId: await chooser.inputValue(), text: await result(first) }
  }
  return { button, click, field, escape, chooser, entries, retry, checkRun, result, launch, startThree }
}

// Replay a callback that was already in flight. Either rejection or returning
// the saved outcome is safe, provided no document or run record changes.
async function replay(page, folder, runId, attempt) {
  const [before, after] = await page.evaluate(
    async ({ folder, runId, attempt }) => {
      const { invoke } = window.__TAURI_INTERNALS__
      const { id } = (await invoke('list_projects')).find((p) => p.folder === folder)
      const read = async () => ({
        project: await invoke('open_project', { id }),
        runs: await invoke('run_history', { id }),
      })
      const before = await read()
      try {
        await invoke('advance_simulation', { id, runId, attempt })
      } catch (reason) {
        if (!String(reason).includes('no longer active')) throw reason
      }
      return [before, await read()]
    },
    { folder, runId, attempt },
  )
  assert.deepEqual(after, before)
  return after
}

export async function testRecovery(page, directory) {
  const { click, escape, chooser, checkRun, result, launch, startThree } = controls(page)
  // Use two independent copies of the pilot exported by the import workflow.
  const pilot = JSON.parse(await readFile(path.join(directory, 'export.json'), 'utf8'))
  for (const task of pilot.items.find((i) => i.id === 'effects').tasks) task.selected = true
  const source = path.join(directory, 'recovery.json')
  await writeFile(source, JSON.stringify(pilot))
  const stopped = await startThree(source, path.join(directory, 'stop'))
  await escape()
  await click('Run history')
  assert.equal(await chooser.inputValue(), stopped.runId)
  await checkRun('Working', 3, ['Completed', 'Completed', 'Working', 'Waiting'])
  await click('Stop run')
  await checkRun('Stopped', 3, partial)
  assert.equal(await result(first), stopped.text)
  const { runs } = await replay(page, stopped.folder, stopped.runId, 3)
  assert.equal(runs.length, 1)
  assert.equal(runs[0].calls, 3)
  await escape()

  await launch(2, 'failure')
  await checkRun('Failed', 3, ['Completed', 'Completed', 'Failed'])
  await result(second)
  await chooser.selectOption(stopped.runId)
  await checkRun('Stopped', 3, partial)
  assert.equal(await result(first), stopped.text)
  await escape()
  console.log('Verified reconnect, stop, stale delivery and a failed worker after one saved result.')

  // The harness terminates this process while worker two is still in flight.
  return startThree(source, path.join(directory, 'restart'))
}

export async function checkRecoveryReopened(page, { folder, runId, text }) {
  const { button, click, field, escape, chooser, entries, retry, checkRun, result } = controls(page)
  await page.locator('.project-list .project').filter({ hasText: folder }).click()
  await button('Review batch · 2').waitFor()
  await click('Run history')
  await checkRun('Interrupted', 3, partial)
  assert.equal(await chooser.inputValue(), runId)
  assert.equal(await chooser.locator('option').count(), 1)
  assert.equal(await result(first), text)
  await entries.filter({ hasText: second }).click()
  await page.locator('.sim-note').filter({ hasText: 'may have run' }).waitFor()
  const oldRequest = await field('Recorded request').inputValue()
  await page.screenshot({ path: '.ui-test/desktop-recovery.png' })
  await entries.filter({ hasText: third }).click()
  await page.getByText('This call has not started.').waitFor()
  await escape()

  const edited = 'How does the comparison change at a fixed time step?'
  await click('Edit question')
  await field('Research question').fill(edited)
  await click('Save changes')
  await page.getByRole('heading', { name: edited, exact: true }).waitFor()
  await click('Run history')
  assert.equal(await retry(second).isChecked(), false)
  assert.equal(await retry(third).isChecked(), false)
  assert.equal(await retry(first).count(), 0)
  assert.ok(await button('Review retry').isDisabled())
  await retry(second).check()
  await click('Review retry')
  const brief = await field('Orchestrator brief').inputValue()
  assert.ok(brief.includes(second) && !brief.includes(first) && !brief.includes(third))
  assert.equal(await button('Start batch').count(), 0)
  await click('Review ' + second)
  const reviewed = await field('Worker context').inputValue()
  assert.ok(reviewed.includes(edited) && !oldRequest.includes(edited))
  await click('Save preview')
  await click('Start batch')
  await click('Approve assignments')
  await checkRun('Completed', 2, ['Completed', 'Completed'])
  const retryId = await chooser.inputValue()
  assert.notEqual(retryId, runId)
  const retried = await result(second)
  assert.equal(await field('Recorded request').inputValue(), reviewed)

  await replay(page, folder, runId, 3)
  const { project, runs } = await replay(page, folder, retryId, 2)
  assert.deepEqual(
    runs.map((r) => [r.id, r.calls]),
    [
      [retryId, 2],
      [runId, 3],
    ],
  )
  const tasks = project.document.items.flatMap((item) => item.tasks)
  assert.equal(tasks.find((t) => t.title === first).result, text)
  assert.equal(tasks.find((t) => t.title === second).result, retried)
  assert.deepEqual(
    tasks.filter((t) => t.selected).map((t) => t.title),
    [third],
  )
  assert.equal(project.document.items[0].comments.find((c) => c.id === 'legacy').resolved, false)
  await chooser.selectOption(runId)
  await checkRun('Interrupted', 3, partial)
  assert.equal(await result(first), text)
  await entries.filter({ hasText: second }).click()
  assert.equal(await field('Recorded request').inputValue(), oldRequest)
  await escape()
  await button('Review batch · 1').waitFor()
  console.log('Verified forced restart, explicit scoped retry, duplicate delivery and preserved history.')
}
