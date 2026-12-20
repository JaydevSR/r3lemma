import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { native, drag } from '../desktop-experience.mjs'
import { chooseModel } from '../desktop-conversation.mjs'
import {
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
  const show = () => button(page, 'Add source').click()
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
  await page.locator('.request-details>summary').click()
  const check = page.getByRole('checkbox', { name: /Reference · Measured table/ })
  assert.equal(await check.isChecked(), true)
  await check.uncheck()
  await page.locator('.request-details>summary').click()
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
  await button(page, 'Add excerpt').click()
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
  await button(page, 'Add excerpt').click()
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
    await page.getByRole('button', { name: /^(Park draft|Drafts · \d+ parked)$/ }).click()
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
  assert.equal(await button(page, 'Drafts · 2 parked').count(), 0)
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
  const manage = button(page, 'Drafts · 1 parked')
  await manage.click()
  await page.getByText('Second alternative', { exact: true }).click()
  await button(page, 'Cancel').click()
  assert.equal(await q.inputValue(), 'L at 80')
  await manage.click()
  await page.getByText('Second alternative', { exact: true }).click()
  await field(page, 'Parked draft name').fill('Revised')
  await button(page, 'Rename parked draft').click()
  await page.getByText('Revised', { exact: true }).click()
  await button(page, 'Park current and restore').click()
  assert.equal(await q.inputValue(), 'L at 10')
  await q.fill('')
  await manage.waitFor()
  assert.equal((await history(page, p.id)).length, 2)
  native(pid, 'close')
  await button(page, 'Keep editing').click()
  await manage.waitFor()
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
    const native = el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    )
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
  await button(page, 'Prompts').click()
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
  await button(next, 'Confirm deletion').click()
  assert.equal(await next.locator('option').filter({ hasText: 'Review dimensions copy' }).count(), 0)
  await next.keyboard.press('Escape')
  await quit()
  console.log(
    'Passed prompt editor, reserved names, placeholders, cancellation, action selection, slash, literal paste, quote value, exact preview and restart.',
  )
}
