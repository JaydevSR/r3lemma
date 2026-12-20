import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { drag } from '../desktop-experience.mjs'
import { chooseModel } from '../desktop-conversation.mjs'
import { paper } from '../pdf-fixture.mjs'
import {
  button,
  field,
  invoke,
  projects,
  history,
  box,
  narrow,
  table,
  projectButton,
  seed,
} from './controls.mjs'

export async function math(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const answer =
    '1.05625 then $x^2$ then 1.05625.\n\\[\\frac{x}{y}\\]\nPrice $7.50\n\x60\x60\x60\n$code$\n\x60\x60\x60\n$\\href{unsafe}{x}$ $malformed'
  const p = await seed(app, 'Inspect math', answer)
  const before = await history(page, p.id)
  const wider = await narrow(page)
  const dialog = page.getByRole('dialog', { name: 'Read math' })
  async function open() {
    await button(page, 'More').click()
    await button(page, 'Read math').click()
    await dialog.waitFor()
  }
  await open()
  await dialog.locator('math').first().waitFor()
  const reader = dialog.locator('.math-reading')
  assert.equal(await dialog.locator('math').count(), 2)
  assert.equal(await dialog.locator('a,script,img').count(), 0)
  assert.match(await reader.textContent(), /Price \$7\.50[\s\S]+\$code\$[\s\S]+href/)
  assert.equal(await reader.evaluate((el) => el.clientWidth >= el.scrollWidth - 1), true)
  await reader.locator('.math-formula').first().press('Enter')
  await page.waitForFunction(() => getSelection().toString() === '$x^2$')
  assert.equal(await reader.textContent(), answer)
  await button(dialog, 'Rendered').click()
  await reader.locator('math').first().waitFor()
  const copied = await reader.evaluate((el) => {
    const range = document.createRange(),
      plain = el.querySelectorAll(':scope > span')
    range.setStart(plain[0].firstChild, 0)
    range.setEnd(plain[1].firstChild, plain[1].textContent.indexOf('1.05625') + 7)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    return clipboardData.getData('text/plain')
  })
  assert.equal(copied, '1.05625 then $x^2$ then 1.05625')
  await reader.evaluate((el) => {
    const range = document.createRange(),
      plain = el.querySelectorAll(':scope > span')[1].firstChild
    const at = plain.data.indexOf('1.05625')
    range.setStart(plain, at)
    range.setEnd(plain, at + 7)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await button(dialog, 'Select in answer').click()
  await page.waitForFunction(() => getSelection().toString() === '1.05625')
  await wider()
  assert.deepEqual(await history(page, p.id), before)
  await button(page, 'Explore').click()
  await box(page).fill('Which of the two?')
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Which of the two?').waitFor()
  const snapshot = await invoke(page, 'open_project', { id: p.id })
  assert.equal(snapshot.journal.threads.at(-1).fork.anchor.start, answer.lastIndexOf('1.05625'))
  await button(page, '← Return to parent').click()
  await page.locator('.answer').waitFor()
  await page.evaluate(() => {
    const original = CSS.supports.bind(CSS)
    CSS.supports = (...args) => (args[0] === 'math-style' ? false : original(...args))
  })
  await open()
  await dialog.getByText(/^No supported expressions/).waitFor()
  assert.equal(await reader.textContent(), answer)
  await button(dialog, 'Back to answer').click()
  await quit()
  console.log(
    'Passed math, source and keyboard inspection, clipboard, exact duplicate branch and unavailable renderer at narrow width.',
  )
}

export async function csv(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const second = 'code,label,n,value\n007,"α, ""two""\nand three",,1.2300e-04\n+02,=2+2,@s,-0.00'
  const answer =
    'Prose $x^2$ before\n~~~csv\n' + table + '\n~~~\nUNRELATED\n~~~csv\n' + second + '\n~~~\nPRIVATE END'
  const p = await seed(app, 'PRIVATE QUESTION', answer)
  const before = await invoke(page, 'open_project', { id: p.id })
  const runs = await history(page, p.id)
  await page.evaluate(() => {
    window.denied = false
    window.copies = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.denied) throw new Error('test denial')
          window.copies.push(text)
        },
      },
      configurable: true,
    })
  })
  const copies = () => page.evaluate(() => window.copies)
  const csv = page.getByRole('dialog', { name: 'Copy table as CSV' })
  const view = field(csv, 'CSV preview')
  const copy = button(csv, 'Copy confirmed CSV')
  await button(page, 'More').first().click()
  const open = () => button(page, 'Copy table as CSV').first().click()
  await open()
  assert.equal(await view.inputValue(), table)
  await csv.getByText(/7 rows × 3 columns including header/).waitFor()
  await button(csv, 'Cancel').click()
  assert.deepEqual(await copies(), [])
  await button(page, 'Read math').click()
  const reader = page.getByRole('dialog', { name: 'Read math' })
  await reader.locator('math').waitFor()
  for (const mode of ['Rendered', 'Source']) {
    await button(reader, mode).click()
    await button(reader, 'Copy table as CSV').click()
    assert.equal(await view.inputValue(), table)
    await copy.press('Enter')
    await csv.waitFor({ state: 'hidden' })
  }
  assert.deepEqual(await copies(), [table, table])
  await button(reader, 'Back to answer').click()
  await button(page, 'More').first().click()
  await open()
  await csv.getByLabel('First row').selectOption('omit')
  assert.equal(await view.inputValue(), table.slice(table.indexOf('\n') + 1))
  await csv.getByLabel('Table to copy').selectOption('1')
  assert.equal(await view.inputValue(), second)
  assert.ok(await copy.isDisabled())
  await csv.getByText(/Possible spreadsheet formulas · 4 cells/).waitFor()
  await csv.getByLabel('Formula handling').selectOption('prefix')
  assert.match(await view.inputValue(), /'\+02,'=2\+2,'@s,'-0.00/)
  await csv.getByLabel('Formula handling').selectOption('original')
  await page.evaluate(() => (window.denied = true))
  await copy.click()
  await csv.getByRole('alert').waitFor()
  assert.equal(await view.inputValue(), second)
  assert.deepEqual(await copies(), [table, table])
  await page.evaluate(() => (window.denied = false))
  await copy.click()
  await csv.waitFor({ state: 'hidden' })
  assert.deepEqual(await copies(), [table, table, second])
  assert.deepEqual(await history(page, p.id), runs)
  assert.deepEqual(await invoke(page, 'open_project', { id: p.id }), before)
  await writeFile(
    path.join(bin, 'ui-ask.json'),
    JSON.stringify({ answer: '~~~csv\nid,value\n1,"incomplete\n~~~' }),
  )
  await box(page).fill('What if incomplete?')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await button(page, 'Send').click()
  await button(page, 'More').nth(1).click()
  await button(page, 'Check table source').click()
  await field(page, 'Original table source').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Copy confirmed CSV' }).count(), 0)
  await button(page, 'Cancel').click()
  assert.deepEqual(await copies(), [table, table, second])
  await quit()
  console.log(
    'Passed CSV in rendered and source views, headers and multiple tables, formula decisions, clipboard failure, retry and unchanged evidence.',
  )
}

export async function startPdf(page) {
  await button(page, 'Attach files or conversation').click()
  await button(page, 'Read a PDF locally').click()
  await button(page, 'Choose PDF').waitFor()
}

export async function dropPdf(page, file) {
  const where = '.pdf-reader > .dialog-stack'
  await button(page, 'Choose PDF').waitFor()
  for (const type of ['enter', 'drop']) await drag(page, type, [file], where)
}

export async function pdf(launch, quit) {
  const { page, data } = await launch(true)
  const attempted = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.protocol.startsWith('http') && !url.hostname.endsWith('.localhost')) attempted.push(req.url())
  })
  const file = path.join(data, 'private.pdf')
  await writeFile(file, paper())
  await box(page).fill('My draft is here')
  const begin = Date.now()
  await startPdf(page)
  await dropPdf(page, file)
  const dialog = page.locator('.pdf-reader')
  const image = dialog.locator('canvas')
  const text = field(dialog, 'Extracted page text')
  await dialog.getByText(/Physical page 1 of 3 · Printed label iv/).waitFor()
  const loaded = Date.now()
  assert.match(await text.inputValue(), /LEFT observation[\s\S]+RIGHT unrelated marker/)
  console.log('PDF open ms', loaded - begin, 'columns', JSON.stringify(await text.inputValue()))
  assert.equal(await dialog.locator('a,iframe,embed').count(), 0)
  const painted = () =>
    image.evaluate((el) => {
      const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
      let ink = 0
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 200 && pixels[i + 3]) ink++
      return ink
    })
  assert.ok((await painted()) > 100)
  await dialog.getByRole('combobox', { name: 'Zoom' }).selectOption('1.5')
  await page.waitForFunction(() => document.querySelector('.pdf-reader canvas')?.width === 630)
  await text.waitFor()
  await dialog.getByRole('searchbox').fill('observation')
  await button(dialog, 'Search PDF').click()
  await dialog.getByText('1 of 2 matches').waitFor()
  await button(dialog, 'Next match').click()
  await dialog.getByText(/Physical page 2 of 3 · Printed label 13/).waitFor()
  assert.equal(await image.evaluate((el) => el.width), 450)
  await page.waitForFunction(() => {
    const el = document.querySelector('[aria-label="Extracted page text"]')
    return el?.value.slice(el.selectionStart, el.selectionEnd) === 'Observation'
  })
  await button(dialog, 'Next page').click()
  await dialog.getByText(/No selectable text/).waitFor()
  assert.ok((await painted()) > 100)
  await writeFile(file, paper({ count: 5 }))
  await button(dialog, 'Previous page').click()
  await dialog.getByText(/The PDF changed/).waitFor()
  await dropPdf(page, file)
  await dialog.getByText(/Physical page 1 of 5/).waitFor()
  await button(dialog, 'Choose another PDF').click()
  for (const [data, expect] of [
    ['%PDF-1.6\nbroken', /Unable to read/],
    [paper({ encrypted: true }), /Encrypted|Unable to read/],
    [paper({ count: 201 }), /1 to 200 pages/],
    ['%PDF-' + 'x'.repeat(12 * 1024 * 1024), /12 MiB/],
  ]) {
    await writeFile(file, data)
    await dropPdf(page, file)
    await dialog.getByRole('alert').filter({ hasText: expect }).waitFor()
  }
  await writeFile(file, paper({ count: 200 }))
  await dropPdf(page, file)
  await button(dialog, 'Close reader').click()
  await startPdf(page)
  await button(dialog, 'Paste a passage manually').click()
  await field(page, 'Excerpt name').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await box(page).inputValue(), 'My draft is here')
  assert.deepEqual(await projects(page), [])
  assert.deepEqual(attempted, [])
  await box(page).fill('')
  await quit()
  console.log(
    'Passed offline PDF zoom, search, labels, rotation, image-only page, replaced file, malformed, encrypted, oversize, cancel and manual fallback.',
  )
}

export async function passage(launch, quit) {
  const { page, bin, data } = await launch(true)
  const file = path.join(data, 'private-source.pdf')
  await writeFile(file, paper())
  const q = box(page)
  await q.fill('Check the reported passage')
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-pdf-pass')
  const dialog = page.locator('.pdf-reader')
  const area = field(dialog, 'Extracted page text')
  const passage = field(dialog, 'Passage text')
  const include = dialog.getByLabel('I checked the passage against this page')
  const add = button(dialog, 'Add PDF excerpt')
  const open = async () => {
    await startPdf(page)
    await dropPdf(page, file)
    await area.waitFor()
  }
  const choose = async () => {
    await area.evaluate((el) => {
      const needle = 'Repeat number.'
      const start = el.value.lastIndexOf(needle)
      if (start === el.value.indexOf(needle)) throw Error('Missing repeated passage')
      el.focus()
      el.setSelectionRange(start, start + needle.length, 'backward')
    })
    await button(dialog, 'Review selected passage').click()
    assert.equal(await passage.inputValue(), 'Repeat number.')
    assert.equal(await field(dialog, 'Printed page label').inputValue(), 'iv')
    assert.ok(await add.isDisabled())
  }
  const calls = async () =>
    ((await readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')).match(/^ui-pdf-pass\s*$/gm) ?? [])
      .length
  const initial = await calls()
  await open()
  await choose()
  await button(dialog, 'Cancel passage').click()
  await area.waitFor()
  assert.equal(await page.locator('.attachments').count(), 0)
  await choose()
  await include.check()
  await writeFile(file, paper({ count: 4 }))
  await add.click()
  await dialog.getByText(/The PDF changed/).waitFor()
  assert.equal(await passage.inputValue(), 'Repeat number.')
  await button(dialog, 'Paste a passage manually').click()
  assert.match(
    await field(page, 'Location (optional)').inputValue(),
    /Unverified · Physical page 1 · Printed label iv/,
  )
  assert.equal(await field(page, 'Text').inputValue(), 'Repeat number.')
  await page.keyboard.press('Escape')
  await writeFile(file, paper())
  await open()
  await dialog.getByLabel('Go to page').selectOption('3')
  await dialog.getByText(/No selectable text/).waitFor()
  await button(dialog, 'Paste a passage manually').click()
  assert.match(
    await field(page, 'Location (optional)').inputValue(),
    /Unverified · Physical page 3 · Printed label 14/,
  )
  await page.keyboard.press('Escape')
  await open()
  await choose()
  await field(dialog, 'Printed page label').fill('v')
  await field(dialog, 'Source name').fill('Checked paper')
  await include.check()
  await passage.fill('Corrected number.')
  assert.equal(await include.isChecked(), false)
  await include.check()
  await add.click()
  const preview = page.locator('.rendered-request')
  await preview.filter({ hasText: 'Edited transcription · Unverified' }).waitFor({ state: 'attached' })
  assert.match(await preview.textContent(), /Physical page 1 · Corrected label v/)
  await writeFile(file, paper({ count: 4 }))
  await button(page, 'Send').click()
  await page
    .getByText(/PDF changed|PDF access expired/)
    .first()
    .waitFor()
  assert.equal(await calls(), initial)
  await button(page, 'Checked paper').click()
  await button(page, 'Use as manual excerpt').click()
  await preview.filter({ hasText: 'Unverified manual copy' }).waitFor({ state: 'attached' })
  await button(page, 'Remove Checked paper').click()
  await writeFile(file, paper())
  await open()
  await choose()
  await field(dialog, 'Source name').fill('Reviewed paper')
  await field(dialog, 'Column, figure or section').fill('Left column, second occurrence')
  await include.check()
  await add.press('Enter')
  await preview.filter({ hasText: 'Reviewed extraction' }).waitFor({ state: 'attached' })
  const expected = await preview.textContent()
  assert.match(
    expected,
    /Reviewed paper · locator \[PDF · Physical page 1 · Printed label iv · Left column, second occurrence · Reviewed extraction\]\nRepeat number\.\n/,
  )
  assert.equal(expected.split('Repeat number.').length, 2)
  assert.doesNotMatch(
    expected,
    /RIGHT unrelated|LEFT observation|private-source|%PDF|binding|digest|[A-Z]:\\\\/,
  )
  assert.deepEqual(await projects(page), [])
  assert.equal(await calls(), initial)
  await writeFile(
    path.join(bin, 'ui-pdf-pass.json'),
    JSON.stringify({ answer: 'The selected sentence is a repetition.' }),
  )
  await button(page, 'Send').click()
  await page.locator('.answer').waitFor()
  assert.equal(await calls(), initial + 1)
  assert.equal((await readFile(path.join(bin, 'ui-pdf-pass.txt'), 'utf8')).replaceAll('\r', ''), expected)
  const [p] = await projects(page)
  await quit()
  const reopened = (await launch()).page
  await projectButton(reopened, p).click()
  await reopened.locator('.answer').waitFor()
  const loaded = await invoke(reopened, 'open_project', { id: p.id })
  assert.equal(loaded.journal.turns[0].excerpts[0].text, 'Repeat number.')
  assert.doesNotMatch(JSON.stringify(loaded.journal), /token|digest|private-source|RIGHT unrelated/)
  assert.equal(loaded.document.links.length, 0)
  await reopened.locator('.question-bubble summary').click()
  await button(reopened, 'Include in follow-up').click()
  await reopened.getByText(/File access expired/).waitFor()
  await button(reopened, 'Remove Reviewed paper').click()
  assert.equal(await calls(), initial + 1)
  await quit()
  console.log(
    'Passed single PDF passage review, printed and physical numbering, scan fallback, manual edits, changed file and exactly one scoped request with restart.',
  )
}
