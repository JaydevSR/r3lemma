import { modelTrigger } from '../model-picker.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { drag } from '../desktop-experience.mjs'
import { chooseModel, editContext, closeReview } from '../desktop-conversation.mjs'
import { button, field, invoke, addPaper, history, box, focused, narrow, projectButton, seed, action } from './controls.mjs'

export async function recoverQuestion(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const project = await seed(app)
  const before = await invoke(page, 'open_project', { id: project.id })
  const owner = { projectId: project.id, threadId: before.journal.threads[0].id, session: 'other' }
  await action(page, 'recover unsent')
  const checkbox = page.getByLabel('Recover unsent questions after a crash')
  assert.equal(await checkbox.isChecked(), false)
  await checkbox.check()
  await page.keyboard.press('Escape')
  const question = 'Unsent question Δ'
  await box(page).fill(question)
  async function waitForCopies(count) {
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      const copies = await invoke(page, 'recover_questions', owner)
      if (copies.length === count) return copies
      await page.waitForTimeout(100)
    }
    assert.fail('Unexpected number of recovery copies, wanted ' + count)
  }
  assert.equal((await waitForCopies(1))[0].question, question)
  // Reload the renderer without running the native close/discard handler.
  await page.reload()
  await projectButton(page, project).click()
  await page.locator('.turn').first().waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('r3lemma.recoverQuestions')), 'true')
  assert.equal((await invoke(page, 'recover_questions', owner)).length, 1)
  await page.getByText('Recover unsent question (1)').click()
  assert.equal(await box(page).inputValue(), '')
  await button(page, 'Restore question').click()
  assert.equal(await box(page).inputValue(), question)
  assert.deepEqual(await invoke(page, 'open_project', { id: project.id }), before)
  await box(page).fill('')
  await waitForCopies(0)
  await quit()
  console.log('Passed opt-in, scoped question recovery without dispatch or project changes.')
}

export async function kept(launch, quit) {
  const app = await launch(true)
  const { page, data } = app
  const p = await seed(app)
  const { ref, saved } = await addPaper(page, p)
  const owner = { projectId: p.id, threadId: saved.journal.threads[0].id }
  const q = box(page)
  const { DatabaseSync } = await import('node:sqlite')
  function registry(query, read = false) {
    const db = new DatabaseSync(path.join(data, 'registry.sqlite3'))
    try {
      return read ? db.prepare(query).all() : db.exec(query)
    } finally {
      db.close()
    }
  }
  async function park(place, name, value) {
    await box(place).fill(value)
    await composerAction(place, /^(Park draft|Drafts · \d+ parked)$/)
    await field(place, 'Name for current draft').fill(name)
    await button(place, 'Park current draft').click()
  }
  const file = path.join(data, 'observed.txt')
  await writeFile(file, 'L = 104 · selected excerpt')
  await q.fill('Find the next measurement')
  await composerAction(page, 'Add source')
  await field(page, 'Find source').fill('Measured table')
  await field(page, 'Find source').press('Enter')
  for (const type of ['enter', 'drop']) await drag(page, type, [file], '.ask-box')
  await button(page, 'observed.txt').click()
  await button(page, 'Keep full text').click()
  await button(page, 'Attach selection').click()
  await park(page, 'This one', 'Private unsent μ')
  await park(page, 'Window sibling', 'Only in RAM')
  await composerAction(page, 'Drafts · 2 parked')
  await page.getByText('This one', { exact: true }).click()
  await button(page, 'Keep on this device').click()
  await page.getByText('L = 104 · selected excerpt', { exact: true }).waitFor()
  registry("CREATE TRIGGER reject_draft BEFORE INSERT ON private_drafts BEGIN SELECT RAISE(FAIL,'disk test'); END")
  await button(page, 'Save on this device').click()
  await page.getByText(/Save failed. Your window draft is unchanged/).waitFor()
  assert.equal(registry('SELECT * FROM private_drafts', true).length, 0)
  assert.equal(await page.locator('.draft-status').innerText(), '2 drafts in this window')
  registry('DROP TRIGGER reject_draft')
  await button(page, 'Save on this device').click()
  await page.getByText('Saved on this device.', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  const rows = registry('SELECT payload FROM private_drafts', true)
  assert.equal(rows.length, 1)
  assert.doesNotMatch(
    rows[0].payload,
    /Only in RAM|Window sibling|token|digest|ui-ask|retryRun|permission|[A-Z]:\\\\/,
  )
  assert.equal(JSON.parse(rows[0].payload).needsFiles.length, 1)
  assert.equal(JSON.parse(rows[0].payload).sourceRevisions[ref.id], ref.updated)
  await composerAction(page, 'Drafts · 1 parked')
  await page.getByText('Window sibling', { exact: true }).click()
  await button(page, 'Discard draft').click()
  await button(page, 'Confirm discard').click()
  await page.keyboard.press('Escape')
  await page.locator('.draft-status').waitFor({ state: 'detached' })
  const edited = saved.document.items.find((i) => i.id === ref.id)
  edited.summary = 'New measurement'
  edited.updated = new Date(Date.now() + 1000).toISOString()
  await invoke(page, 'save_document', { id: p.id, revision: saved.revision, document: saved.document })
  const source = path.join(data, 'backup'),
    folder = path.join(data, 'copy')
  await mkdir(source)
  await mkdir(folder)
  await invoke(page, 'backup_project', { id: p.id, folder: source })
  const copy = await invoke(page, 'restore_project', { source, folder })
  const destination = path.join(data, 'project.json')
  await invoke(page, 'export_project', { id: p.id, destination })
  for (const f of [destination, path.join(source, 'project.sqlite3')]) {
    assert.doesNotMatch(await readFile(f, 'utf8'), /Private unsent|selected excerpt|Window sibling|private_drafts/)
  }
  assert.equal((await invoke(page, 'list_device_drafts', { ...owner, projectId: copy.id })).here.length, 0)
  await assert.rejects(
    invoke(page, 'read_device_draft', { ...owner, projectId: copy.id, id: JSON.parse(rows[0].payload).id }),
  )
  await quit()
  const next = (await launch()).page
  await projectButton(next, p).click()
  await composerAction(next, 'Drafts · 1 saved')
  const choose = () => next.getByRole('button', { name: /^This one ·/ }).click()
  await choose()
  await next.getByText('Private unsent μ', { exact: true }).waitFor()
  await button(next, 'Cancel').click()
  await box(next).fill('Already editing')
  async function openKept() {
    await composerAction(next, 'Park draft')
    await button(next, 'Saved on this device (1)').click()
    await choose()
  }
  await openKept()
  await button(next, 'Cancel').click()
  assert.equal(await box(next).inputValue(), 'Already editing')
  await openKept()
  await button(next, 'Park current and restore').click()
  await next.getByText(/File access expired/).waitFor()
  assert.equal(await box(next).inputValue(), 'Private unsent μ')
  await next.getByText(/A source changed or is unavailable/).waitFor()
  assert.equal(await button(next, 'Save locally').isDisabled(), true)
  await button(next, 'observed.txt · Check file').click()
  await button(next, 'Use as manual excerpt').click()
  await button(next, 'Remove source Measured table').click()
  await button(next, 'Remove observed.txt').click()
  await box(next).fill('')
  await composerAction(next, 'Drafts · 1 parked')
  await next.getByText('Already editing', { exact: true }).click()
  await button(next, 'Restore draft').click()
  assert.equal(await box(next).inputValue(), 'Already editing')
  await box(next).fill('')
  await composerAction(next, 'Drafts · 1 saved')
  await button(next, 'Delete saved draft This one').click()
  registry(
    "CREATE TRIGGER reject_delete BEFORE DELETE ON private_drafts BEGIN SELECT RAISE(FAIL,'delete test'); END",
  )
  await button(next, 'Confirm deletion').click()
  await next.getByText(/delete test/).waitFor()
  registry('DROP TRIGGER reject_delete')
  await button(next, 'Confirm deletion').click()
  await next.getByText('No saved drafts for this discussion.').waitFor()
  await next.keyboard.press('Escape')
  await park(next, 'Clear me', 'Delete all test')
  await composerAction(next, 'Drafts · 1 parked')
  await next.getByText('Clear me', { exact: true }).click()
  await button(next, 'Keep on this device').click()
  await button(next, 'Save on this device').click()
  await button(next, 'Clear all saved drafts on this device (1)').click()
  await button(next, 'Confirm deletion').click()
  await next.getByText('Deleted from this device.').waitFor()
  await next.keyboard.press('Escape')
  assert.equal((await history(next, p.id)).length, 1)
  await quit()
  const offline = (await launch(false, true)).page
  await projectButton(offline, p).click()
  assert.equal((await invoke(offline, 'list_device_drafts', owner)).ids.length, 0)
  assert.equal(await box(offline).inputValue(), '')
  await quit()
  console.log(
    'Passed selective private draft save and failure, delete rollback, retry, backup isolation, changed source, expired file, protected restore and offline clear.',
  )
}

export async function budget(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  await q.fill('ΔQ = μ × 10⁻⁹')
  await composerAction(page, 'Add excerpt')
  await field(page, 'Text').fill('値 1.06000\nΔ 0.00000')
  await button(page, 'Keep excerpt').click()
  const meter = page.locator('.request-size [data-used]')
  const preview = page.locator('.rendered-request')
  async function check() {
    await meter.waitFor({ timeout: 15000 })
    await page.waitForFunction(
      () =>
        document
          .querySelector('.rendered-request')
          ?.textContent.endsWith('Current question\n' + document.querySelector('.question-input').value),
      undefined,
      { timeout: 15000 },
    )
    const [used, limit] = await meter.evaluate((el) => [+el.dataset.used, +el.dataset.limit])
    assert.equal(Buffer.byteLength(await preview.textContent()), used)
    assert.ok(used <= limit)
    return { used, limit }
  }
  await check()
  const review = await editContext(page)
  const choice = page.getByRole('checkbox', { name: /Excerpt 1/ })
  await choice.uncheck()
  await button(review, '1 omitted').press('Enter')
  assert.ok(await focused(button(page, 'Excerpt · Excerpt 1')))
  await page.keyboard.press('Enter')
  assert.ok(await focused(choice))
  await page.getByLabel('Question alone').check()
  await closeReview(page)
  await modelTrigger(page, 'Conversation model').click()
  const popup = page.locator('[data-model-picker-content]')
  await button(popup, 'Simulation').click()
  await popup.locator('[data-model-id="Sim Analyst"]').click()
  await page.getByText(/Simulation only/).waitFor()
  await q.fill('x')
  const { used, limit } = await check()
  assert.equal(await q.inputValue(), 'x')
  const wide = await narrow(page)
  await button(page, '2 omitted').press('Enter')
  await page.keyboard.press('Enter')
  assert.ok(await focused(page.getByLabel('Question alone')))
  await closeReview(page)
  const exact = 'x'.repeat(limit - used + 1)
  await q.fill(exact.slice(1))
  assert.equal((await q.inputValue()).length, exact.length - 1)
  assert.equal((await check()).used, limit - 1)
  await q.fill(exact)
  assert.equal((await check()).used, limit)
  await q.fill(exact + 'x')
  await page.getByText('Over the request limit', { exact: false }).first().waitFor({ timeout: 15000 })
  assert.equal(await button(page, 'Send').isDisabled(), true)
  assert.equal(await q.inputValue(), exact + 'x')
  await q.fill('')
  await button(page, 'Remove Excerpt 1').click()
  await wide()
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed multibyte request accounting, changed model, keyboard omission links and limit minus one, exact and over at 680 × 520.',
  )
}

export async function omissions(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  await chooseModel(page, 'ui-slow')
  await q.fill('Interrupted answer')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await button(page, 'Send').click()
  await button(page, 'Stop').click()
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  const stopped = (await history(page, p.id))[0]
  await q.fill('Missing reply')
  await button(page, 'Save locally').click()
  await page.getByText('Missing reply', { exact: true }).waitFor()
  await q.fill('Check omissions')
  await button(page, '2 omitted').click()
  const list = page.locator('.omission-list')
  const unfinished = list.locator('[data-reason=unfinishedReply]')
  const missing = list.locator('[data-reason=missingReply]')
  await unfinished.waitFor()
  assert.equal(await unfinished.getAttribute('data-id'), stopped.attempts[0].request.taskId)
  assert.doesNotMatch(await missing.innerText(), /bytes/)
  await button(unfinished, 'Inspect attempt').click()
  const dialog = page.getByRole('dialog', { name: 'Run history' })
  await dialog.locator('.sim-progress').getByText('Stopped', { exact: true }).waitFor()
  assert.equal(await dialog.locator('.sim-current select').inputValue(), stopped.id)
  await page.keyboard.press('Escape')
  assert.equal(await q.inputValue(), 'Check omissions')
  const review = await editContext(page)
  const previous = page.getByRole('checkbox', { name: /Rate > 0.1/ })
  await previous.uncheck()
  await button(review, '3 omitted').click()
  const excluded = list.locator('[data-reason=excluded]')
  assert.match(await excluded.innerText(), /Excluded by choice.*UTF-8 bytes/)
  await page.getByLabel('Question alone').check()
  await list.locator('[data-reason=questionOnly]').nth(2).waitFor()
  await page.getByLabel('Question alone').uncheck()
  await excluded.waitFor()
  await button(excluded, 'Earlier exchange · Rate > 0.1').click()
  await previous.check()
  await button(review, '2 omitted').waitFor()
  await closeReview(page)
  await chooseModel(page, 'ui-ask')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  const input = await page.locator('.rendered-request').textContent()
  await button(page, 'Send').click()
  await page.locator('.attempt[data-state=Completed]').nth(1).waitFor()
  const last = (await history(page, p.id))[0]
  assert.equal(last.attempts[0].request.text, input)
  assert.deepEqual(
    last.chat.omissions.map((o) => o.reason),
    ['missingReply', 'unfinishedReply'],
  )
  assert.doesNotMatch(input, /Interrupted answer|Missing reply|unfinishedReply|omitted/)
  await page.locator('.recorded-input>summary').last().click()
  await page.getByText('Omitted when sent · 2').click()
  await page.locator('.recorded-input .omission-note').last().waitFor()
  await quit()
  console.log(
    'Passed typed omission navigation, failed attempt inspection, draft preservation, live re-inclusion and exact recorded inputs.',
  )
}

export async function savedReply(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app)
  const { DatabaseSync } = await import('node:sqlite')
  function project(sql) {
    const db = new DatabaseSync(path.join(p.folder, 'project.sqlite3'))
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  const wide = await narrow(page)
  const calls = () => readFile(path.join(bin, 'calls.log'), 'utf8')
  const baseline = await calls()
  const draft = box(page)
  const question = 'Δq = μ × 10⁻⁹\n\nWhich value changes?'
  const response = 'A saved reply after a temporary write failure.'
  await draft.fill(question)
  await draft.evaluate((el) => el.setSelectionRange(2, 8, 'backward'))
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer: response }))
  const log = page.locator('.discussion-log')
  await page.locator('.request-size [data-used]').waitFor()
  const before = await log.boundingBox()
  const review = await editContext(page)
  const text = review.locator('.rendered-request')
  const first = await text.textContent()
  assert.ok(first.includes('Rate > 0.1'))
  assert.match(await review.locator('.request-destination').innerText(), /Charges may apply.*Codex CLI.*ui-ask/s)
  assert.equal(await review.getByRole('button', { name: 'Send', exact: true }).count(), 0)
  const alone = review.getByRole('checkbox', { name: 'Question alone' })
  const instant = await alone.evaluate(async (el) => {
    el.click()
    await Promise.resolve()
    return [
      document.querySelector('.rendered-request')?.textContent ?? null,
      document.querySelector('button[aria-label="Send"]').disabled,
    ]
  })
  assert.deepEqual(instant, [null, true])
  await button(review, '1 omitted').waitFor()
  const approved = await text.textContent()
  assert.ok(!approved.includes('Rate > 0.1') && approved.endsWith(question))
  const heading = review.locator('.dialog-top')
  const back = button(review, 'Back to question')
  const bounds = async () => Promise.all([heading.boundingBox(), back.boundingBox()])
  await button(review, 'Go to exact text').click()
  const top = await bounds()
  await review.locator('.request-controls').evaluate((el) => (el.scrollTop = el.scrollHeight))
  assert.deepEqual(await bounds(), top)
  assert.ok(top[0].y >= 0 && top[1].y + top[1].height <= 520)
  assert.equal(await text.textContent(), approved)
  await closeReview(page)
  assert.ok(await focused(draft))
  assert.deepEqual(await draft.evaluate((el) => [el.selectionStart, el.selectionEnd, el.selectionDirection]), [
    2,
    8,
    'backward',
  ])
  assert.deepEqual(await log.boundingBox(), before)
  assert.equal(await calls(), baseline)
  // Fail only the write that would store the already returned answer.
  project(
    "CREATE TRIGGER reject_reply BEFORE UPDATE ON work_runs WHEN json_extract(NEW.record,'$.state')='Completed' BEGIN SELECT RAISE(ABORT,'reply disk test'); END",
  )
  await button(page, 'Send').click()
  await page.locator('.answer-label').filter({ hasText: 'Save paused' }).waitFor()
  const retry = button(page, 'Retry saving reply')
  await retry.waitFor()
  await page
    .locator('.attempt')
    .getByText(/reply disk test/)
    .waitFor()
  assert.equal(await readFile(path.join(bin, 'ui-ask.txt'), 'utf8'), approved)
  const one = await calls()
  assert.deepEqual(one.slice(baseline.length).trim().split(/\s+/), ['ui-ask'])
  await page.keyboard.press('Escape')
  assert.ok(await retry.isEnabled())
  assert.equal((await history(page, p.id))[0].state, 'Working')
  await page.screenshot({ path: '.ui-test/desktop-save-reply.png' })
  project('DROP TRIGGER reject_reply')
  await retry.press('Enter')
  await page.locator('.answer').filter({ hasText: response }).waitFor()
  const [last] = await history(page, p.id)
  assert.equal(last.calls, 1)
  assert.equal(last.attempts[0].request.text, approved)
  assert.equal(last.attempts[0].response, response)
  assert.equal(await calls(), one)
  await wide()
  await quit()
  console.log(
    'Passed immediate invalidation, bounded exact text, draft selection, failed reply write and save-only retry with one call.',
  )
}
