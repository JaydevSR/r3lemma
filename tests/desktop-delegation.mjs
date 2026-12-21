import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { modelPicker } from './model-picker.mjs'

const folder = (directory) => path.join(directory, 'delegation-study')
const worker = 'ui-codex-worker'
const reviewer = 'claude-sonnet-5-5'
const question = 'Can the paired observations isolate the effect of time step?'
const changedQuestion = 'Which additional measurements should we collect next?'
const privateNote = 'Unpublished calibration notes.'
const privateTitle = 'Separate calibration study'
const task = 'Propose a controlled comparison'
const answer = 'Compare two time steps at the same system size.'
const instructions = 'Does the proposed comparison support a causal conclusion?'
const review = 'The comparison controls for size, but no outcomes have been measured.'
let expectedCalls, beforeReview, workerInput, reviewInput

function project() {
  const updated = new Date().toISOString()
  const root = {
    id: 'root',
    title: 'Independent review study',
    kind: 'Section',
    status: 'Open',
    objective: question,
    summary: '',
    guidance: '',
    history: [],
    comments: [],
    tasks: [],
    updated,
  }
  const study = {
    ...root,
    id: 'study',
    parentId: root.id,
    title: 'Time step comparison',
    objective: '',
    tasks: [{ id: 'compare', title: task, depth: 'Quick assessment', details: '', selected: true, done: false }],
  }
  const sibling = {
    ...root,
    id: 'calibration',
    parentId: root.id,
    title: privateTitle,
    objective: '',
    summary: privateNote,
  }
  return {
    id: 'delegation',
    title: root.title,
    color: '#70dec0',
    updated,
    items: [root, study, sibling],
    links: [],
  }
}

async function snapshot(page, directory) {
  return page.evaluate(async (location) => {
    const { invoke } = window.__TAURI_INTERNALS__
    const { id } = (await invoke('list_projects')).find((p) => p.folder === location)
    return invoke('open_project', { id })
  }, folder(directory))
}

async function calls(bin) {
  try {
    return (await readFile(path.join(bin, 'calls.log'), 'utf8')).split(/\r?\n/).filter(Boolean)
  } catch (reason) {
    if (reason.code === 'ENOENT') return []
    throw reason
  }
}

function controls(page) {
  const modal = page.locator('dialog[open]')
  const button = (name, scope = modal) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const text = (name) => modal.getByRole('textbox', { name, exact: true })
  const entries = modal.locator('.sim-entries button')
  const output = modal.locator('.sim-output')
  async function completed(count) {
    const progress = modal.locator('.sim-progress')
    await progress.getByText('Completed', { exact: true }).waitFor({ timeout: 15000 })
    await progress.getByText(count + (count === 1 ? ' call' : ' calls'), { exact: true }).waitFor()
    assert.equal(await entries.count(), count)
  }
  async function result(model, prompt, summary) {
    assert.equal(await output.locator('.sim-result').innerText(), summary)
    const active = entries.and(page.locator('[aria-pressed="true"]'))
    assert.ok((await active.locator('small').innerText()).includes(model))
    assert.equal(await text('Recorded request').inputValue(), prompt)
  }
  return { modal, button, click, text, entries, output, completed, result }
}

async function checkLinks(page, directory, bin, capture = false) {
  const { modal, button, click, output, completed, result } = controls(page)
  await completed(1)
  await result(reviewer, reviewInput, review)
  await button('View original result', output).waitFor()
  assert.equal(await button('Promote to finding', output).count(), 0)
  assert.equal(await button('Delegate review', output).count(), 0)
  if (capture) await page.screenshot({ path: '.ui-test/desktop-delegation.png' })
  await click('View original result', output)
  await completed(2)
  await result(worker, workerInput, answer)
  await click('View review', output)
  await completed(1)
  await result(reviewer, reviewInput, review)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  await button('Review batch · 0', page).waitFor()
  assert.deepEqual(await snapshot(page, directory), beforeReview)
  assert.deepEqual(await calls(bin), expectedCalls)
}

export async function testDelegation(page, directory, bin) {
  const { modal, button, click, text, entries, output, completed, result } = controls(page)
  const picker = modelPicker(page)
  const source = path.join(directory, 'delegation.json')
  expectedCalls = await calls(bin)
  await mkdir(folder(directory))
  await writeFile(source, JSON.stringify(project()))
  await writeFile(path.join(bin, worker + '.json'), JSON.stringify({ summary: answer }))
  await writeFile(path.join(bin, reviewer + '.json'), JSON.stringify({ summary: review }))
  await click('Import project', page)
  await text('Project or workspace JSON').fill(source)
  await click('Preview import')
  await text('Destination folder').fill(folder(directory))
  await click('Import project')
  await modal.waitFor({ state: 'hidden' })

  await click('Review batch · 1', page)
  await modal.locator('.sim-options > summary').click()
  assert.equal(await picker.current('Orchestrator'), 'Sim Planner')
  for (const name of ['Sim Analyst', 'Sim Reviewer'])
    await modal.getByRole('checkbox', { name, exact: true }).uncheck()
  await click('Add worker')
  await picker.open('Worker 1')
  await picker.click('Codex CLI')
  await picker.model(worker).click()
  await picker.close()
  await modal.locator('.sim-options > summary').click()
  await click('Save preview')
  await button('Start batch').waitFor()
  await click('Review ' + task)
  workerInput = await text('Worker context').inputValue()
  assert.ok(workerInput.includes(question) && workerInput.includes(task))
  assert.ok(!workerInput.includes(privateTitle) && !workerInput.includes(privateNote))
  assert.deepEqual(await calls(bin), expectedCalls)
  await click('Start batch')
  await click('Approve assignments')
  await completed(2)
  await entries.filter({ hasText: task }).click()
  await result(worker, workerInput, answer)
  expectedCalls.push(worker)
  assert.deepEqual(await calls(bin), expectedCalls)
  assert.equal(await readFile(path.join(bin, worker + '.txt'), 'utf8'), workerInput)
  await page.keyboard.press('Escape')

  // Change live context so rebuilding the worker request from the project would be visible.
  await click('Edit question', page)
  await text('Research question').fill(changedQuestion)
  await click('Save changes')
  await page.getByRole('heading', { name: changedQuestion, exact: true }).waitFor()
  beforeReview = await snapshot(page, directory)
  const original = beforeReview.document.items.flatMap((item) => item.tasks)
  assert.equal(original.length, 1)
  assert.equal(original[0].result, answer)
  assert.equal(original[0].selected, false)
  assert.equal(original[0].done, false)
  await click('Run history', page)
  await entries.filter({ hasText: task }).click()
  await click('Delegate review', output)
  await page.getByRole('dialog', { name: 'Delegate review', exact: true }).waitFor()
  await picker.open('Reviewer')
  await picker.click('Claude Code')
  await picker.model(reviewer).click()
  await picker.close()
  await text('Review instructions').fill(instructions)
  assert.equal(await button('Start review').count(), 0)
  await click('Save preview')
  await button('Start review').waitFor()
  const request = text('Review request')
  assert.equal(await request.isEditable(), false)
  reviewInput = await request.inputValue()
  for (const included of [workerInput, answer, instructions]) assert.ok(reviewInput.includes(included))
  for (const excluded of [privateTitle, privateNote, changedQuestion, folder(directory)])
    assert.ok(!reviewInput.includes(excluded), 'Unexpected reviewer input: ' + excluded)
  assert.deepEqual(await calls(bin), expectedCalls)
  await click('Start review')
  expectedCalls.push(reviewer)
  await checkLinks(page, directory, bin, true)
  assert.equal(await readFile(path.join(bin, reviewer + '.txt'), 'utf8'), reviewInput)
  console.log('Verified a single Claude review of the approved Codex request and answer without project edits.')
}

export async function checkDelegationReopened(page, directory, bin) {
  const { button, click } = controls(page)
  const project = page.locator('.project-list .project').filter({ hasText: folder(directory) })
  await project.click()
  await project.and(page.locator('.is-active')).waitFor()
  await button('Review batch · 0', page).waitFor()
  await click('Run history', page)
  await checkLinks(page, directory, bin)
  await click('Run history', page)
  await click('View original result')
  await click('Promote to finding')
  const inspector = page.locator('.ins-modal')
  await inspector.getByText('Second opinions · 1', { exact: true }).click()
  await click('Compare with original', inspector)
  const compare = page.getByRole('dialog', { name: 'Original and critique' })
  await compare.getByText(/This is a critique/).waitFor()
  assert.deepEqual(await compare.locator('.compared-text').allTextContents(), [answer, review])
  await click('Done', compare)
  assert.deepEqual(await calls(bin), expectedCalls)
  const response = inspector.getByRole('textbox', { name: 'Reviewer response' })
  await response.selectText()
  await click('Use selected excerpt', inspector)
  const citation = inspector
    .locator('.review-box')
    .filter({ has: page.getByText('Use review excerpt', { exact: true }) })
    .last()
  await citation.getByRole('textbox', { name: 'Objection', exact: true }).fill('Check the original assumption.')
  await click('Save objection', citation)
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const saved = await snapshot(page, directory)
  const objection = saved.document.items.find((i) => i.origin)?.reviewLog[0]
  assert.equal(objection.citation.excerpt, review)
  assert.equal(objection.reason, 'Check the original assumption.')
  await click('Close node', inspector)
  await checkReviewCopies(page, directory, saved.id, objection)
  assert.deepEqual(await calls(bin), expectedCalls)
  console.log('Verified linked reviews after restart and restore, and a readable objection without run history.')
}

async function checkReviewCopies(page, directory, id, objection) {
  const invoke = (command, args) =>
    page.evaluate(([cmd, data]) => window.__TAURI_INTERNALS__.invoke(cmd, data), [command, args])
  const backup = path.join(directory, 'delegation-backup')
  const restored = path.join(directory, 'delegation-restored')
  const imported = path.join(directory, 'delegation-import')
  const source = path.join(directory, 'delegation-copy.json')
  for (const dir of [backup, restored, imported]) await mkdir(dir)

  await invoke('backup_project', { id, folder: backup })
  const copy = await invoke('restore_project', { source: backup, folder: restored })
  const history = await invoke('run_history', { id: copy.id })
  const { citation } = copy.document.items.find((i) => i.origin).reviewLog[0]
  assert.deepEqual(citation, objection.citation)
  assert.ok(history.some((run) => run.id === citation.run))
  assert.ok(history.some((run) => run.id === citation.review && run.delegatedFrom.runId === citation.run))

  await invoke('export_project', { id, destination: source })
  const [preview] = await invoke('preview_import', { source })
  const json = await invoke('import_project', { source, selection: preview.digest, folder: imported })
  assert.deepEqual(await invoke('run_history', { id: json.id }), [])
  assert.deepEqual(json.document.items.find((i) => i.origin).reviewLog[0], objection)
}
