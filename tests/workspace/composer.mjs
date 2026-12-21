import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { native, drag } from '../desktop-experience.mjs'
import { chooseModel, editContext, closeReview } from '../desktop-conversation.mjs'
import {
  narrow,
  button,
  field,
  invoke,
  addPaper,
  history,
  box,
  focused,
  projectButton,
  selectedRow,
  seed,
  action,
} from './controls.mjs'

export async function sources(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const { ref, saved } = await addPaper(page, p)
  const q = box(page)
  const show = () => composerAction(page, 'Add source')
  await q.pressSequentially('Read @table')
  const list = page.locator('.composer-results')
  assert.equal(await list.count(), 0)
  await show()
  await page.getByLabel(/Suggest project sources/).check()
  const lookup = field(page, 'Find source')
  await lookup.fill('Rivera 10.1000/fine')
  await lookup.press('Enter')
  const preview = page.locator('.rendered-request')
  await preview.filter({ hasText: ref.updated }).waitFor({ state: 'attached' })
  assert.ok((await preview.textContent()).includes('Table 2'))
  await show()
  await lookup.fill('Measured table')
  await lookup.press('Enter')
  assert.equal(await button(page, 'Remove source Measured table').count(), 1)
  await editContext(page)
  const check = page.getByRole('checkbox', { name: /Reference · Measured table/ })
  assert.equal(await check.isChecked(), true)
  await check.uncheck()
  await closeReview(page)
  await q.fill('')
  await q.pressSequentially('Read @table')
  await list.waitFor()
  await q.press('Escape')
  assert.deepEqual(await q.evaluate((el) => [el.value, el.selectionStart]), ['Read @table', 11])
  for (const sample of [
    '@article{key,',
    '@testset',
    'mail@example.org',
    'Q /2',
    '$Q$',
    '/tmp/results.csv',
    'Read @paper.txt:7-8',
  ]) {
    await q.fill('')
    await q.pressSequentially(sample)
    assert.equal(await list.count(), 0)
    assert.equal(await q.inputValue(), sample)
  }
  await q.fill('Read @table')
  assert.equal(await list.count(), 0)
  await q.fill('Read  now')
  await q.evaluate((el) => el.setSelectionRange(5, 5))
  await q.pressSequentially('@table')
  await list.waitFor()
  await q.press('ArrowDown')
  await q.press('Enter')
  assert.equal(await q.inputValue(), 'Read  now')
  await preview.filter({ hasText: ref.updated }).waitFor({ state: 'attached' })
  const edited = saved.document.items.find((i) => i.id === ref.id)
  edited.summary = 'Corrected measurement'
  edited.updated = new Date(Date.now() + 1000).toISOString()
  await invoke(page, 'save_document', { id: p.id, revision: saved.revision, document: saved.document })
  await button(page, 'Send').click()
  await page.getByText('Previously displayed request').waitFor()
  await page.getByText(/A source changed or is unavailable/).waitFor()
  assert.equal(await button(page, 'Send').isDisabled(), true)
  assert.equal((await history(page, p.id)).length, 1)
  await button(page, 'Remove source Measured table').click()
  await q.fill('')
  await quit()
  console.log(
    'Passed source DOI search, duplicate prevention, revisions, checklist, literal scientific text, deliberate @ choice and stale approval rejection.',
  )
}

async function chooseLastRow(page) {
  await button(page, 'More').first().press('Enter')
  await button(page, 'Select answer text').press('Enter')
  const original = field(page, 'Original answer')
  await original.press('Control+End')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowLeft')
  assert.equal(await field(page, 'Selected passage').inputValue(), '1.05625')
  await button(page, 'Use selected text').press('Enter')
}

export async function ask(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  const preview = page.locator('.rendered-request')
  await q.fill('Existing draft')
  await chooseLastRow(page)
  const ask = async () => {
    await button(page, 'More').press('Enter')
    await button(page, 'Ask about this').press('Enter')
  }
  await ask()
  await field(page, 'Follow-up question').fill('Cancelled edit')
  await button(page, 'Cancel').click()
  assert.equal(await q.inputValue(), 'Existing draft')
  await ask()
  await field(page, 'Follow-up question').fill('Which row?')
  await button(page, 'Add quote to question').click()
  await button(page, 'Original passage').click()
  await selectedRow(page)
  assert.equal(await q.inputValue(), 'Which row?')
  await preview.filter({ hasText: '· Quote ·' }).waitFor({ state: 'attached' })
  assert.doesNotMatch(await preview.textContent(), /anchor|turnId|before|after.*106/)
  await button(page, 'Quote').click()
  await field(page, 'Text').fill('Edited selection')
  await button(page, 'Keep excerpt').click()
  await button(page, 'Quote · Edited').waitFor()
  await button(page, 'Remove Quote').click()
  const original = page.getByText(/Earlier exchange still contains the quote/)
  await original.waitFor()
  await original.getByRole('button').click()
  const previous = page.getByRole('checkbox', { name: /Rate > 0.1/ })
  assert.ok(await focused(previous))
  await previous.uncheck()
  await preview.waitFor({ state: 'attached' })
  assert.doesNotMatch(await preview.textContent(), /1\.05625|Edited selection/)
  await closeReview(page)
  assert.equal((await history(page, p.id)).length, 1)
  await q.fill('')
  await quit()
  console.log(
    'Passed Ask about this cancellation, exact repeated occurrence, edited excerpt, private origin, earlier history warning and no launches.',
  )
}

export async function recall(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), '')
  await q.fill('Second question')
  await composerAction(page, 'Add excerpt')
  await field(page, 'Text').fill('Never recall attachment')
  await button(page, 'Keep excerpt').click()
  await button(page, 'Save locally').click()
  await page.locator('.turn').nth(1).waitFor()
  await q.fill('Keep this question')
  await button(page, 'Recall question').last().click()
  await page.getByLabel(/Use Up and Down/).check()
  await button(page, 'Cancel').click()
  assert.equal(await q.inputValue(), 'Keep this question')
  await button(page, 'Recall question').last().click()
  await button(page, 'Replace question text').click()
  assert.equal(await q.inputValue(), 'Second question')
  assert.equal(await page.locator('.attachments>div').count(), 0)
  await q.fill('')
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), 'Second question')
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), 'Rate > 0.1')
  await q.press('ArrowDown')
  await q.press('ArrowDown')
  assert.equal(await q.inputValue(), '')
  await q.press('ArrowUp')
  await q.press('Escape')
  assert.equal(await q.inputValue(), '')
  await q.press('ArrowUp')
  await q.press('End')
  await q.pressSequentially(' edited')
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), 'Second question edited')
  await q.fill('')
  await composerAction(page, 'Add excerpt')
  await field(page, 'Text').fill('Preserve this')
  await button(page, 'Keep excerpt').click()
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), '')
  await button(page, 'Remove Excerpt 1').click()
  await button(page, 'New question here').click()
  await q.press('ArrowUp')
  assert.equal(await q.inputValue(), '')
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed recall opt-in, protection, text-only restoration, arrows, Escape, editing and branch boundaries.',
  )
}

export async function parked(launch, quit) {
  const app = await launch(true)
  const { page, pid } = app
  const p = await seed(app)
  const q = box(page)
  await chooseModel(page, 'ui-slow')
  await q.fill('Slow answer')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  async function park(name, text) {
    await q.fill(text)
    await composerAction(page, /^(Park draft|Drafts · \d+ parked)$/)
    await field(page, 'Name for current draft').fill(name)
    await button(page, 'Park current draft').click()
    assert.equal(await q.inputValue(), '')
  }
  const file = path.join(app.data, 'initial.txt')
  await writeFile(file, 'L = 80')
  for (const type of ['enter', 'drop']) await drag(page, type, [file], '.ask-box')
  await button(page, 'initial.txt').click()
  await button(page, 'Keep full text').click()
  await button(page, 'Attach selection').click()
  await park('First alternative', 'L at 80')
  await writeFile(file, 'L = 10')
  await park('Second alternative', 'L at 10')
  await page.getByText('2 drafts in this window', { exact: true }).waitFor()
  await button(page, 'Stop').click()
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  await page.keyboard.press('Control+n')
  await q.fill('Separate discussion')
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Separate discussion').waitFor()
  await button(page, 'Question actions').click()
  assert.equal(await button(page, 'Drafts · 2 parked').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.draft-status').click()
  await page.getByText('First alternative', { exact: true }).click()
  await button(page, 'Restore draft').click()
  assert.equal(await q.inputValue(), 'L at 80')
  await page
    .getByText(/A selected file changed/)
    .first()
    .waitFor()
  assert.equal(await button(page, 'Send').isDisabled(), true)
  await button(page, 'Remove initial.txt').click()
  const manage = () => composerAction(page, 'Drafts · 1 parked')
  await manage()
  await page.getByText('Second alternative', { exact: true }).click()
  await button(page, 'Cancel').click()
  assert.equal(await q.inputValue(), 'L at 80')
  await manage()
  await page.getByText('Second alternative', { exact: true }).click()
  await field(page, 'Parked draft name').fill('Revised')
  await button(page, 'Rename parked draft').click()
  await page.getByText('Revised', { exact: true }).click()
  await button(page, 'Park current and restore').click()
  assert.equal(await q.inputValue(), 'L at 10')
  await q.fill('')
  await button(page, 'Question actions').click()
  await button(page, 'Drafts · 1 parked').waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await history(page, p.id)).length, 2)
  native(pid, 'close')
  await button(page, 'Keep editing').click()
  await button(page, 'Question actions').click()
  await button(page, 'Drafts · 1 parked').waitFor()
  await page.keyboard.press('Escape')
  native(pid, 'close')
  await button(page, 'Discard and close').waitFor()
  await quit(() => {
    void button(page, 'Discard and close')
      .click()
      .catch(() => {})
  })
  const next = (await launch()).page
  await projectButton(next, p).click()
  await next.locator('.answer').first().waitFor()
  assert.equal(await next.locator('.draft-status').count(), 0)
  assert.equal((await history(next, p.id)).length, 2)
  await quit()
  console.log(
    'Passed parking during a live run, project isolation, footer, rename, protected restore, close guard, discard and restart without a follow-up launch.',
  )
}

async function pasteText(page, text) {
  return box(page).evaluate((el, value) => {
    el.focus()
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', value)
    const native = el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    if (native) document.execCommand('insertText', false, value)
    return native
  }, text)
}

export async function paste(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  const data = 'Δ'.repeat(2046) + '\t \nQ'
  assert.equal(Buffer.byteLength(data), 4096)
  assert.equal(await pasteText(page, data.slice(0, -1)), true)
  assert.equal(await q.inputValue(), data.slice(0, -1))
  const reset = async () => {
    await q.fill('a old b')
    await q.evaluate((el) => el.setSelectionRange(2, 5, 'backward'))
    assert.equal(await pasteText(page, data), false)
    assert.equal(await field(page, 'Full paste').inputValue(), data)
  }
  const expectOriginal = async () => {
    await page.locator('.question-input:focus').waitFor()
    assert.deepEqual(
      await q.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd, el.selectionDirection]),
      ['a old b', 2, 5, 'backward'],
    )
  }
  await reset()
  await button(page, 'Cancel').click()
  await expectOriginal()
  await reset()
  await button(page, 'Make excerpt').click()
  await button(page, 'Cancel paste').click()
  await expectOriginal()
  await reset()
  await button(page, 'Keep inline').click()
  await page.waitForFunction(() => document.querySelector('.question-input').value.startsWith('a Δ'))
  assert.equal(await q.inputValue(), 'a ' + data + ' b')
  await q.press('Control+z')
  assert.equal(await q.inputValue(), 'a old b')
  await reset()
  await button(page, 'Make excerpt').click()
  await field(page, 'Excerpt name').fill('Special set')
  await field(page, 'Location (optional)').fill('Row 08')
  await button(page, 'Keep excerpt').click()
  assert.equal(await q.inputValue(), 'a old b')
  const preview = page.locator('.rendered-request')
  await preview.filter({ hasText: 'Row 08' }).waitFor({ state: 'attached' })
  assert.ok((await preview.textContent()).includes(data))
  await button(page, 'Move paste inline').click()
  await page.waitForFunction(() => document.querySelector('.question-input').value.startsWith('a Δ'))
  assert.equal(await q.inputValue(), 'a ' + data + ' b')
  assert.equal(await button(page, 'Move paste inline').count(), 0)
  await q.fill('')
  await pasteText(page, 'X'.repeat(500001))
  await button(page, 'Make excerpt').click()
  assert.equal(await button(page, 'Keep excerpt').isDisabled(), true)
  assert.equal((await field(page, 'Text').inputValue()).length, 500001)
  await button(page, 'Cancel paste').click()
  await pasteText(page, '# r3lemma handoff v1\n## Question\n' + data)
  await button(page, 'Save selected passages').waitFor()
  await button(page, 'Cancel').click()
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed large paste boundary, both cancellation paths, selection direction, native undo, reversible excerpt, oversize validation and handoff priority.',
  )
}

export async function prompts(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const q = box(page)
  const dialog = page.getByRole('dialog', { name: 'Research prompts' })
  await q.fill('Before middle after')
  await q.evaluate((el) => el.setSelectionRange(7, 13))
  await composerAction(page, 'Prompts')
  await button(dialog, 'Create prompt').click()
  await field(dialog, 'Prompt name').fill('Review dimensions')
  await field(dialog, 'Prompt text').fill('Report {{unit}} exactly')
  await button(dialog, 'Save prompt').click()
  await button(dialog, 'Duplicate prompt').click()
  await button(dialog, 'Save prompt').click()
  await button(dialog, 'Edit prompt').click()
  await field(dialog, 'Prompt name').fill('Review dimensions')
  await button(dialog, 'Save prompt').click()
  await dialog.getByRole('alert').waitFor()
  await button(dialog, 'Cancel edit').click()
  assert.equal(await button(dialog, 'Insert prompt').isDisabled(), true)
  await button(dialog, 'Cancel').click()
  assert.equal(await q.inputValue(), 'Before middle after')
  await q.focus()
  await q.evaluate((el) => el.setSelectionRange(7, 13))
  await action(page, 'review dimensions')
  await field(dialog, 'Value for unit').fill('μm')
  await button(dialog, 'Insert prompt').click()
  assert.equal(await q.inputValue(), 'Before Report μm exactly after')
  await q.fill('')
  await q.pressSequentially('Q /2')
  assert.equal(await page.locator('.composer-results').count(), 0)
  await q.fill('')
  await pasteText(page, '/challenge')
  assert.equal(await q.inputValue(), '/challenge')
  assert.equal(await page.locator('.composer-results').count(), 0)
  await chooseLastRow(page)
  await q.fill('')
  await q.pressSequentially('/challenge')
  await page.locator('.composer-results').waitFor()
  await q.press('ArrowDown')
  await q.press('Enter')
  await button(dialog, 'Use selected passage').click()
  assert.equal(await field(dialog, 'Value for quote').inputValue(), '1.05625')
  await button(dialog, 'Insert prompt').click()
  const result = await q.inputValue()
  assert.ok(result.includes('1.05625') && !result.includes('/challenge'))
  await page.locator('.rendered-request').filter({ hasText: result }).waitFor({ state: 'attached' })
  assert.equal((await history(page, p.id)).length, 1)
  await q.fill('')
  await quit()
  const next = (await launch()).page
  await projectButton(next, p).click()
  await next.locator('.answer').waitFor()
  await action(next, 'review dimensions copy')
  await button(next, 'Delete prompt').click()
  await button(next, 'Keep prompt').click()
  assert.ok(await focused(button(next, 'Delete prompt')))
  await button(next, 'Delete prompt').click()
  await button(next, 'Confirm deletion').click()
  const options = next.getByRole('option')
  await options.filter({ hasText: 'Review dimensions' }).first().waitFor()
  assert.equal(await options.filter({ hasText: 'Review dimensions copy' }).count(), 0)
  await next.keyboard.press('Escape')
  await quit()
  console.log(
    'Passed prompt editor, reserved names, placeholders, cancellation, action selection, slash, literal paste, quote value, exact preview and restart.',
  )
}

export async function insertions(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app)
  const draft = box(page)
  const restore = await narrow(page)
  const prompt = page.getByRole('dialog', { name: 'Research prompts' })
  const select = (name) => button(prompt, name).click()
  await draft.fill('A replacement here.')
  await draft.evaluate((el) => el.setSelectionRange(2, 13, 'backward'))
  await composerAction(page, 'Prompts')
  const query = field(prompt, 'Filter prompts')
  await query.fill('No prompt with this name')
  await prompt.getByText('No matching prompts.').waitFor()
  assert.ok(await button(prompt, 'Insert prompt').isDisabled())
  await select('Clear search')
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'r3lemma.prompts' && !window.allowPrompts) throw Error('test storage failure')
      return save.call(this, key, value)
    }
  })
  const value = field(prompt, 'Prompt text')
  for (let i = 1; i <= 7; i++) {
    await select('Create prompt')
    await field(prompt, 'Prompt name').fill('Limit ' + i)
    await value.fill('literal $1 · α\n' + i)
    if (i === 1) {
      await select('Save prompt')
      await prompt.getByRole('alert').filter({ hasText: 'Could not save' }).waitFor()
      await value.evaluate((e) => {
        e.focus()
        e.setSelectionRange(2, 6, 'backward')
      })
      await page.keyboard.press('Escape')
      await select('Keep editing')
      assert.ok(await focused(value))
      assert.deepEqual(await value.evaluate((e) => [e.selectionStart, e.selectionEnd, e.selectionDirection]), [
        2,
        6,
        'backward',
      ])
      assert.equal(await value.inputValue(), 'literal $1 · α\n1')
      await page.evaluate(() => (window.allowPrompts = true))
    }
    await select('Save prompt')
    assert.ok(await focused(query))
    await prompt
      .locator('.prompt-detail h3')
      .getByText('Limit ' + i)
      .waitFor()
  }
  const saved = prompt.getByRole('option', { selected: true })
  assert.match(await saved.innerText(), /Limit 7/)
  assert.equal(await saved.getAttribute('aria-current'), 'true')
  await query.fill('limit 6')
  await query.press('Enter')
  const preview = prompt.locator('.ws-quote')
  const expected = 'A literal $1 · α\n6 here.'
  assert.equal(await preview.textContent(), expected)
  const caret = expected.indexOf(' here.')
  await select('Insert prompt')
  await page.waitForFunction((caret) => document.querySelector('.question-input').selectionStart === caret, caret)
  assert.equal(await draft.inputValue(), expected)
  await draft.fill('')
  await draft.pressSequentially('/limit')
  const menu = page.getByRole('listbox', { name: 'Matching prompts' })
  await menu.waitFor()
  assert.equal(await menu.getByRole('option').count(), 7)
  await draft.press('ArrowUp')
  const active = menu.locator('[aria-selected=true]')
  assert.match(await active.innerText(), /Limit 7/)
  assert.equal(await draft.getAttribute('aria-activedescendant'), await active.getAttribute('id'))
  assert.ok(
    await active.evaluate((el) => {
      const row = el.getBoundingClientRect()
      const menu = el.parentElement.getBoundingClientRect()
      const q = document.querySelector('.question-input').getBoundingClientRect()
      return (
        row.top >= menu.top &&
        row.bottom <= menu.bottom &&
        menu.top >= 0 &&
        menu.bottom <= innerHeight &&
        (menu.bottom <= q.top + 6 || menu.top >= q.top + 22)
      )
    }),
  )
  const composing = async (type) => draft.dispatchEvent(type, { data: 'λ' })
  await composing('compositionstart')
  await draft.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await composing('compositionend')
  assert.equal(await menu.count(), 0)
  assert.equal(await draft.inputValue(), '/limit')
  assert.equal(await prompt.count(), 0)
  await draft.fill('')
  await draft.pressSequentially('/limit')
  await draft.press('Escape')
  assert.equal(await menu.count(), 0)
  assert.equal(await draft.inputValue(), '/limit')
  assert.equal((await history(page, p.id)).length, 1)
  await draft.fill('')
  await restore()
  await quit()
  console.log(
    'Passed failed prompt write, edit guard, search, Unicode replacement and caret, visible last option, IME cancellation, literal Escape and no calls.',
  )
}

export async function materials(launch, quit) {
  const { page, pid, data } = await launch(true, true)
  const attach = () => composerAction(page, 'Attach files or conversation')
  const q = box(page)
  const question = 'Which control is comparable?'
  const original = 'Δ 1.05625\n80,0.1000,1.05625'
  const pathA = path.join(data, 'measurement.csv')
  await writeFile(pathA, original)
  const dialog = page.locator('dialog[open]')
  const press = (name) => button(dialog, name).click()
  await q.fill(question)
  const restore = await narrow(page)
  await attach()
  const pick = button(dialog, 'Choose text files')
  await pick.press('Enter')
  await dialog.locator('.attachment-options:disabled').waitFor()
  assert.equal(native(pid, 'cancelPicker'), true)
  await dialog.locator('.attachment-options button:focus').waitFor()
  assert.ok(await focused(pick))
  await page.keyboard.press('Escape')
  await page.locator('.question-input:focus').waitFor()
  assert.equal(await q.inputValue(), question)
  // The target may disappear before an asynchronous directory read returns.
  await page.evaluate(() => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      const result = normal(...args)
      if (String(args[0]).endsWith('/list_text_files')) {
        window.fetch = normal
        await new Promise((resolve) => (window.finishListing = resolve))
        window.inspectionResponse = result.then(() => true)
      }
      return result
    }
  })
  for (const action of ['enter', 'drop']) await drag(page, action, [pathA], '.ask-box')
  await page.getByText('Inspecting local files…').waitFor()
  await composerAction(page, 'Add excerpt')
  await field(dialog, 'Text').fill('Protected text')
  await page.evaluate(async () => {
    window.finishListing()
    await Promise.resolve()
    await window.inspectionResponse
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  assert.equal(await field(dialog, 'Text').inputValue(), 'Protected text')
  await press('Cancel')
  assert.deepEqual(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_projects')), [])
  for (const action of ['enter', 'drop']) await drag(page, action, [pathA], '.ask-box')
  await press('measurement.csv')
  const raw = field(dialog, 'File contents')
  await raw.press('Control+Home')
  await raw.press('Shift+ArrowRight')
  await dialog.getByText('Lines 1–1 · 2 UTF-8 bytes').waitFor()
  await raw.press('Control+Shift+End')
  assert.deepEqual(await raw.evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, original.length])
  await raw.press('Control+End')
  await raw.press('Shift+ArrowLeft')
  assert.equal(await raw.evaluate((el) => el.selectionDirection), 'backward')
  await raw.press('Control+Shift+Home')
  assert.deepEqual(await raw.evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, original.length])
  await press('Keep full text')
  await press('Selected · 1 · Review excerpts')
  await dialog.locator('.selected-passage summary:focus').waitFor()
  await page.keyboard.press('Enter')
  assert.equal(await dialog.locator('.selected-passage details[open] .ws-quote').textContent(), original)
  await press('Attach selection')
  await page.locator('.question-input:focus').waitFor()
  assert.equal(await q.inputValue(), question)
  // Keep the host clipboard untouched and count attempted writes.
  await page.evaluate(() => {
    window.clips = []
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: async (value) => window.clips.push(value),
    })
  })
  await composerAction(page, 'Copy for my agent')
  assert.equal(
    await field(dialog, 'Text to copy').inputValue(),
    question + '\n\nmeasurement.csv · Lines 1–2\n' + original,
  )
  await writeFile(pathA, 'Changed')
  await press('Copy text')
  await dialog.getByRole('alert').filter({ hasText: 'changed' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.clips), [])
  await dialog.getByRole('checkbox', { name: /measurement\.csv/ }).uncheck()
  await press('Copy text')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => window.clips), [question])
  await q.fill('Newer draft')
  await composerAction(page, 'Paste answer')
  await dialog.getByText(/draft has changed/).waitFor()
  const answer = field(dialog, 'External answer')
  await answer.fill('A quoted answer')
  await press('Use current draft instead')
  await field(dialog, 'Original question').fill('Manually edited')
  await press('Return to copied request')
  assert.equal(await field(dialog, 'Original question').inputValue(), question)
  await press('Use current draft instead')
  assert.equal(await field(dialog, 'Original question').inputValue(), 'Manually edited')
  await press('Return to copied request')
  assert.equal(await answer.inputValue(), 'A quoted answer')
  await press('Save exchange')
  await page.locator('.turn').waitFor()
  assert.equal(await q.inputValue(), 'Newer draft')
  const [project] = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_projects'))
  const stored = await invoke(page, 'open_project', { id: project.id })
  assert.equal(stored.journal.turns[0].question, question)
  assert.deepEqual(stored.journal.turns[0].excerpts, [])
  assert.deepEqual(await history(page, project.id), [])
  await q.fill('')
  await button(page, 'Remove measurement.csv').click()
  await restore()
  await quit()
  console.log(
    'Passed native text picker cancel, interrupted listing, stale copy rejection, exact clipboard text, edited question recovery, changed draft and zero calls.',
  )
}
