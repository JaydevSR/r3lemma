import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { drag, native } from '../desktop-experience.mjs'
import { chooseModel, excerpt } from '../desktop-conversation.mjs'
import { paper } from '../pdf-fixture.mjs'
import {
  action,
  button,
  checkFocusHandoff,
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
  const p = await seed(app, 'Inspect **math** at $2x$', answer)
  await page.locator('.turn-question strong').waitFor()
  await page.locator('.turn-question math').waitFor()
  assert.equal(await page.locator('.answer math').count(), 2)
  assert.equal(await page.locator('.answer pre code').textContent(), '$code$')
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
  assert.match(await reader.innerText(), /Price \$7\.50[\s\S]+\$code\$[\s\S]+href/)
  assert.equal(await reader.evaluate((el) => el.clientWidth >= el.scrollWidth - 1), true)
  await reader.locator('.math-formula').first().press('Enter')
  await page.waitForFunction(() => getSelection().toString() === '$x^2$')
  assert.equal(await reader.textContent(), answer)
  await button(dialog, 'Rendered').click()
  await reader.locator('math').first().waitFor()
  const copied = await reader.evaluate((el) => {
    const range = document.createRange(),
      plain = el.querySelectorAll('span[data-start]:not([data-formula])')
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
      plain = el.querySelectorAll('span[data-start]:not([data-formula])')[1].firstChild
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

export async function markdown(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const formula = String.raw`\(\operatorname{Var}(X) < \widetilde{V}_2\)`
  const answer = [
    '# Plain title',
    '## Plain subtitle',
    '### Third level ###',
    '#### Another section',
    '##### Detail',
    '###### Fine detail',
    '',
    'Underlined title',
    '================',
    '',
    'Underlined subtitle',
    '-------------------',
    '',
    '## A **result**',
    '',
    'First *occurrence*. Then **occurrence** with ' + formula + ' here.',
    '',
    '- A fraction $2/3$',
    '- An inequality $x > 0$',
    '',
    String.raw`\[\begin{aligned}
f(x)&=\boxed{\lfloor x\rfloor} \\
g(x)&=\frac{1}{2}
\end{aligned}\]`,
    '',
    '| Measure | Bound |',
    '| --- | ---: |',
    '| $|x|$ | $x_1^2$ |',
    '',
    '> Text with \`$code$\`.',
    '',
    '~~~python',
    'foo = "$code$"',
    '~~~',
    '',
    '~~~math',
    'x^2 + y^2',
    '~~~',
    '',
    'A [reference](https://example.org) and [bad](javascript:alert(1))',
    '',
    '<img src="https://invalid.example/x" onerror="alert(1)">',
    '',
    String.raw`$\unknownCommand{x}$ and $\href{evil}{click}$ stay literal.`,
  ].join('\n')
  const project = await seed(app, 'How does **this** work?', answer)
  const saved = await history(page, project.id)
  const reply = page.locator('.turn .answer')
  async function check(view) {
    assert.deepEqual(await view.locator('h1,h2,h3,h4,h5,h6').allTextContents(), [
      'Plain title', 'Plain subtitle', 'Third level', 'Another section', 'Detail', 'Fine detail',
      'Underlined title', 'Underlined subtitle', 'A result',
    ])
    assert.equal(await view.locator('h2 strong').textContent(), 'result')
    assert.equal(await view.locator('li math').count(), 2)
    assert.equal(await view.locator('math').count(), 7)
    assert.equal(await view.locator('math mtable').count(), 1)
    assert.equal(await view.locator('table tbody td math').count(), 2)
    assert.equal(await view.locator('blockquote code').textContent(), '$code$')
    assert.equal(await view.locator('pre code').textContent(), 'foo = "$code$"')
    assert.equal(await view.locator('a').getAttribute('href'), 'https://example.org/')
    assert.equal(await view.locator('img,script,iframe,[onerror]').count(), 0)
    assert.match(await view.textContent(), /unknownCommand.*href/)
    assert.ok(await view.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  }
  await check(reply)
  await button(page, 'Run history').click()
  const runs = page.locator('.sim-history')
  await check(runs.locator('.sim-result'))
  await button(runs, 'Compare saved answers').click()
  const comparison = page.locator('.compare-answers')
  await check(comparison.locator('.compared-text').first())
  await button(comparison, 'Done').click()
  if (await runs.isVisible()) await page.keyboard.press('Escape')
  await button(page, 'Why?').click()
  const why = page.getByRole('dialog', { name: 'Why?', exact: true })
  await check(why.locator('.statement > blockquote'))
  await button(why, 'Back to answer').click()
  await button(page, 'More').click()
  await button(page, 'Read math').click()
  const reader = page.locator('.math-reading')
  await check(reader)
  await reader.locator('.math-formula').first().press('Enter')
  await page.waitForFunction((text) => getSelection().toString() === text, formula)
  await button(page, 'Select in answer').click()
  await button(page, 'Selected text ×').waitFor()
  await button(page, 'Why?').click()
  await why.locator('.statement > blockquote math').waitFor()
  assert.equal(await why.locator('.statement > blockquote .math-formula').getAttribute('title'), formula)
  await button(why, 'Back to answer').click()
  await box(page).press('Control+f')
  const find = field(page, 'Find in discussion')
  await find.fill('occurrence')
  await find.press('Enter')
  await button(page, 'Select matched answer text').click()
  await page.waitForFunction(() => getSelection().toString() === 'occurrence')
  assert.equal(
    await page.evaluate(() => getSelection().anchorNode.parentElement.closest('strong')?.textContent),
    'occurrence',
  )
  await button(page, 'Explore').click()
  await box(page).fill('Which occurrence?')
  await button(page, 'Save locally').click()
  await page.locator('.turn-question').filter({ hasText: 'Which occurrence?' }).waitFor()
  const snapshot = await invoke(page, 'open_project', { id: project.id })
  assert.equal(snapshot.journal.threads.at(-1).fork.anchor.start, answer.lastIndexOf('occurrence'))
  assert.deepEqual(await history(page, project.id), saved)
  await quit()
  console.log(
    'Passed Markdown, math, literal code, safe links, evidence, formula selection and exact branch offsets.',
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
  assert.ok(await csv.getByLabel('Table to copy').evaluate((el) => el === document.activeElement))
  assert.equal(await view.inputValue(), second)
  assert.ok(await copy.isDisabled())
  await csv.getByText(/Possible spreadsheet formulas · 4 cells/).waitFor()
  await csv.getByLabel('Formula handling').selectOption('prefix')
  assert.match(await view.inputValue(), /'\+02,'=2\+2,'@s,'-0.00/)
  assert.equal(await csv.locator('[data-marked=true]').count(), 4)
  await button(csv, 'Original table source').click()
  assert.equal(await field(csv, 'Original table source').inputValue(), second)
  assert.equal(await copy.count(), 0)
  await button(csv, 'CSV preview').click()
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
  await open()
  await csv.getByLabel('Table to copy').selectOption('1')
  await csv.getByLabel('First row').selectOption('omit')
  await button(csv, 'Original table source').click()
  await button(csv, 'Copy original source').click()
  await csv.waitFor({ state: 'hidden' })
  assert.deepEqual(await copies(), [table, table, second, second])
  assert.deepEqual(await history(page, p.id), runs)
  assert.deepEqual(await invoke(page, 'open_project', { id: p.id }), before)
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer: '~~~csv\nid,value\n1,"incomplete\n~~~' }))
  await box(page).fill('What if incomplete?')
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await button(page, 'Send').click()
  await button(page, 'More').nth(1).click()
  await button(page, 'Check table source').click()
  await field(page, 'Original table source').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Copy confirmed CSV' }).count(), 0)
  await button(page, 'Cancel').click()
  assert.deepEqual(await copies(), [table, table, second, second])
  await quit()
  console.log(
    'Passed CSV in rendered and source views, headers and multiple tables, formula decisions, clipboard failure, retry and unchanged evidence.',
  )
}

export async function startPdf(page) {
  await composerAction(page, 'Attach files or conversation')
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
  await page.waitForFunction(() => document.querySelector('.pdf-reader canvas')?.style.width === '630px')
  await text.waitFor()
  await dialog.getByRole('searchbox').fill('observation')
  await button(dialog, 'Search PDF').click()
  await dialog.getByText('1 of 2 matches').waitFor()
  await button(dialog, 'Next match').click()
  await dialog.getByText(/Physical page 2 of 3 · Printed label 13/).waitFor()
  assert.deepEqual(await image.evaluate((el) => [el.style.width, el.width, el.width * el.height <= 4000000]), [
    '450px',
    900,
    true,
  ])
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
    ((await readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')).match(/^ui-pdf-pass\s*$/gm) ?? []).length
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
  assert.doesNotMatch(expected, /RIGHT unrelated|LEFT observation|private-source|%PDF|binding|digest|[A-Z]:\\\\/)
  assert.deepEqual(await projects(page), [])
  assert.equal(await calls(), initial)
  await writeFile(
    path.join(bin, 'ui-pdf-pass.json'),
    JSON.stringify({ answer: 'The selected sentence is a repetition.' }),
  )
  await button(page, 'Send').click()
  await page.locator('.answer').waitFor()
  assert.equal(await calls(), initial + 1)
  assert.equal(await readFile(path.join(bin, 'ui-pdf-pass.txt'), 'utf8'), expected)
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

export async function readingAnchor(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const phrase = 'μΔ = 1.05625'
  const line = (i) =>
    'Observation ' +
    i +
    '. Hold one variable fixed while comparing the two measurements. Read each difference at the same time step.'
  const equation = '\\[' + Array.from({ length: 64 }, (_, i) => 'Q_{' + i + '}').join('+') + '\\]'
  const answer = [
    phrase,
    'The original source is preserved, including blank lines.',
    ...Array.from({ length: 48 }, (_, i) => line(i)),
    phrase,
    equation,
    'z'.repeat(2400),
  ].join('\n\n')
  const title = 'Which observation changes at fixed size?'
  const p = await seed(app, title, answer)
  const historyBefore = await history(page, p.id)
  const draft = box(page)
  const press = (name) => button(page, name).first().click()
  const log = page.locator('.discussion-log')
  const prose = page.locator('.turn .answer').first()
  assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), title)
  const settle = () =>
    page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))),
    )
  const marker = answer.indexOf('Observation 28.')
  const read = (position = false) =>
    prose.evaluate(
      (el, { marker, position }) => {
        const scroller = el.closest('.discussion-log')
        const range = document.createRange()
        const run = el.querySelector('[data-start="' + marker + '"]')
        range.setStart(run.firstChild, 0)
        range.collapse(true)
        const top = () => range.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        if (position) scroller.scrollTop += top() - 5
        return top()
      },
      { marker, position },
    )
  await draft.fill('Keep this unfinished question.')
  await draft.evaluate((el) => el.setSelectionRange(3, 12, 'backward'))
  await read(true)
  await settle()
  const aligned = async (kind) => {
    await settle()
    const offset = await read()
    assert.ok(Math.abs(offset - 5) < 2, kind + ' moved the visible line to ' + offset)
    assert.equal(await prose.locator('.math-formula').getAttribute('title'), equation)
    const paragraphs = await prose.locator('p').allTextContents()
    const original = answer.split('\n\n')
    assert.deepEqual(paragraphs.slice(0, -2), original.slice(0, -2))
    assert.equal(paragraphs.at(-1), original.at(-1))
    assert.equal(await log.evaluate((el) => el.scrollWidth - el.clientWidth), 0)
    assert.equal(await draft.inputValue(), 'Keep this unfinished question.')
  }
  await aligned('initial')
  const control = button(page, 'Why?').first()
  const original = await control.evaluate((el) => getComputedStyle(el).fontSize)
  const divider = page.getByRole('separator', { name: 'Projects pane width' })
  for (let i = 0; i < 8; i++) await divider.press('ArrowRight')
  await aligned('resizing Projects')
  await press('Reading view')
  await aligned('reading mode')
  await press('Exit reading view')
  await aligned('leaving reading mode')
  for (const [size, width] of [
    [13, 900],
    [22, 560],
  ]) {
    await action(page, 'larger text')
    await page.getByLabel('Reading size').selectOption(String(size))
    await page.getByLabel('Column width').selectOption(String(width))
    await press('Apply reading')
    await page.keyboard.press('Escape')
    await aligned('size ' + size)
    assert.equal(await prose.evaluate((el) => getComputedStyle(el).fontSize), size + 'px')
    assert.equal(await control.evaluate((el) => getComputedStyle(el).fontSize), original)
  }
  const restore = await narrow(page)
  await aligned('compact')
  await press('References')
  await press('Conversation')
  await prose.waitFor()
  await aligned('tab return')
  await restore()
  await aligned('wide return')
  await draft.press('Control+f')
  await field(page, 'Find in discussion').fill('Observation 4.')
  await settle()
  await page.keyboard.press('Escape')
  await aligned('closing Find')
  await draft.press('Control+f')
  const search = field(page, 'Find in discussion')
  await search.fill(phrase)
  await search.press('Enter')
  assert.equal(await page.locator('.discussion-find [role=status]').textContent(), '2 of 2')
  await press('Select matched answer text')
  await page.waitForFunction((text) => getSelection()?.toString() === text, phrase)
  const selectedOffset = () =>
    page.evaluate(() => {
      const selection = getSelection()
      return Number(selection.anchorNode.parentElement.dataset.start) + selection.anchorOffset
    })
  assert.equal(await selectedOffset(), answer.lastIndexOf(phrase))
  await press('Explore')
  await draft.fill('Is the second observation an exception?')
  await press('Save locally')
  await page.locator('.branch-context').waitFor()
  await log.locator('.turn-question').filter({ hasText: 'Is the second observation an exception?' }).waitFor()
  await draft.press('Control+f')
  await search.fill(phrase)
  await page.locator('.discussion-find [role=status]').getByText('No matches').waitFor()
  await search.press('Escape')
  await press('← Return to parent')
  await page.waitForFunction((text) => getSelection()?.toString() === text, phrase)
  assert.equal(await selectedOffset(), answer.lastIndexOf(phrase))
  assert.equal(await draft.inputValue(), 'Keep this unfinished question.')
  await press('More')
  await press('Read math')
  const view = page.locator('.math-reading')
  const display = view.locator('.math-formula[data-formula=display]')
  await display.locator('math').waitFor()
  assert.ok(await display.evaluate((el) => el.scrollWidth > el.clientWidth))
  assert.ok(await view.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.equal(await view.evaluate((el) => getComputedStyle(el).fontSize), '22px')
  await display.press('Enter')
  await page.waitForFunction((text) => getSelection()?.toString() === text, equation)
  assert.equal(await view.textContent(), answer)
  await press('Back to answer')
  assert.deepEqual(await history(page, p.id), historyBefore)
  // Deliver an actual CLI double's response only after we've scrolled back
  // to the long first answer. A completion may offer a jump; it cannot take it.
  await chooseModel(page, 'ui-presentation')
  const gate = path.join(app.bin, 'presentation-release')
  const later = 'Reply delivered while the reader was looking elsewhere.'
  await writeFile(path.join(app.bin, 'ui-presentation.json'), JSON.stringify({ answer: later }))
  await draft.fill('How does this result compare?')
  await press('Send')
  await button(page, 'Stop').waitFor()
  await draft.fill('Keep this unfinished question.')
  await read(true)
  await aligned('pending response')
  await writeFile(gate, '')
  await page.locator('.answer').filter({ hasText: later }).waitFor()
  await unlink(gate)
  await aligned('background response')
  await press('Jump to latest reply')
  await page.locator('.answer:focus').filter({ hasText: later }).waitFor()
  assert.equal((await history(page, p.id)).length, historyBefore.length + 1)
  await draft.fill('')
  await quit()
  console.log(
    'Passed exact reading line through pane drag, size, reading and tab changes, repeated Unicode branch, long equation containment, delayed output and deliberate jump.',
  )
}

export async function passageReturn(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const phrase = 'μΔ · 1.05625 👩‍🔬'
  const first = 'PRIVATE-BEFORE · original reading'
  const answer = [
    first,
    phrase,
    ...Array.from({ length: 18 }, (_, i) => 'Hold the other variable fixed · ' + (i + 1)),
    phrase,
    'At fixed h the answer changes.',
  ].join('\n')
  await excerpt(page, 'Measurements Ω', table)
  const project = await seed(app, 'Which line?', answer)
  const snapshot = () => invoke(page, 'open_project', { id: project.id })
  const calls = await history(page, project.id)
  const before = await snapshot()
  const draft = box(page)
  const unsent = 'Which values were held fixed?'
  await draft.fill(unsent)
  const driver = await page.context().newCDPSession(page)
  async function size(width, height) {
    await driver.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 })
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        ),
    )
  }
  await size(1440, 900)
  const node = page.locator('.turn .answer').first()
  const start = answer.lastIndexOf(phrase)
  const select = (start, text) =>
    node.evaluate(
      (node, { start, text }) => {
        const range = document.createRange()
        range.setStart(node.firstChild, start)
        range.setEnd(node.firstChild, start + text.length)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
        node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      },
      { start, text },
    )
  const where = () =>
    node.evaluate((node, start) => {
      const range = document.createRange()
      range.setStart(node.firstChild, start)
      range.collapse(true)
      return range.getBoundingClientRect().top - node.closest('.discussion-log').getBoundingClientRect().top
    }, start)
  const inspect = page.getByRole('dialog', { name: 'Why?', exact: true })
  const keep = page.getByRole('dialog', { name: 'Use in draft', exact: true })
  const press = (name) => button(page, name).first().click()
  const selected = () =>
    page.waitForFunction(
      ({ start, phrase }) => {
        const sel = getSelection()
        return (
          sel?.rangeCount &&
          sel.toString() === phrase &&
          sel.getRangeAt(0).startOffset === start &&
          document.activeElement?.matches('.answer')
        )
      },
      { start, phrase },
    )
  await button(page, 'Why?').scrollIntoViewIfNeeded()
  await select(start, phrase)
  const at = await where()
  await press('Why?')
  await inspect.locator('.passage-records').waitFor()
  assert.equal(await inspect.getAttribute('data-aside'), '')
  assert.equal(await inspect.locator('.statement blockquote').textContent(), phrase)
  assert.match(await inspect.innerText(), /Line 21 · Occurrence 2 of 2/)
  assert.equal(await page.evaluate(() => CSS.highlights.get('statement')?.values().next().value.startOffset), start)
  const record = button(inspect, 'Select record 6')
  await record.press('End')
  await record.press('Enter')
  await inspect.getByText('Record 6 · 80 · 0.1000 · 1.05625', { exact: true }).waitFor()
  await size(680, 520)
  assert.equal(await inspect.getAttribute('data-aside'), null)
  assert.equal(await record.getAttribute('aria-pressed'), 'true')
  assert.equal(await inspect.locator('.statement blockquote').textContent(), phrase)
  assert.equal(
    await inspect.locator('.material-scroll').evaluate((el) => el.clientWidth >= el.scrollWidth - 1),
    true,
  )
  await size(1440, 900)
  assert.equal(await inspect.getAttribute('data-aside'), '')
  await button(inspect, 'Back to answer').press('Enter')
  await selected()
  assert.ok(Math.abs((await where()) - at) < 2)
  await press('More')
  await press('Promote to finding')
  await page.getByRole('dialog', { name: 'Promote to finding' }).waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual(await snapshot(), before)
  await press('Why?')
  await button(inspect, 'Use in draft').click()
  assert.equal(await field(keep, 'Wording').inputValue(), phrase)
  await button(keep, 'Save with this source').click()
  await button(page, 'Kept in Manuscript').click()
  await button(page, 'Original answer').click()
  await selected()
  await press('Why?')
  await button(inspect, 'Open Measurements Ω').click()
  await button(page, 'Close node').waitFor()
  await size(680, 520)
  await page.keyboard.press('Escape')
  await selected()
  assert.equal(await draft.inputValue(), unsent)
  await press('Correct a value')
  await field(page, 'Corrected text').fill(table.replace('80,0.1000,1.05625', '80,0.1000,1.06000'))
  await press('Confirm correction')
  await button(page, 'Review this change').waitFor()
  const text = 'At fixed h the answer changes.'
  await select(answer.indexOf(text), text)
  await press('Use in draft')
  await keep.getByText(/Changed · check the current record/).waitFor()
  assert.equal(await button(keep, 'Save with this source').isDisabled(), true)
  assert.equal(await field(keep, 'Wording').inputValue(), text)
  await button(keep, 'Save text only').click()
  await page.locator('.kept').filter({ hasText: 'Text only · support unknown' }).waitFor()
  const saved = await snapshot()
  const section = saved.document.items.find((i) => i.title === 'Manuscript')
  assert.deepEqual(
    section.passages.map((p) => [p.quote, p.dependencies.length]),
    [
      [phrase, 1],
      [text, 0],
    ],
  )
  assert.ok(!JSON.stringify(saved.document).includes(first))
  assert.equal(await draft.inputValue(), unsent)
  assert.deepEqual(await history(page, project.id), calls)
  await draft.fill('')
  await driver.detach()
  await quit()
  console.log(
    'Passed precise Unicode passage and record return, wide and compact evidence, cancel promotion, independent support, stale source and draft preservation.',
  )
}

export async function paperReview(launch, quit) {
  const { page, pid, data } = await launch(true, true)
  const file = path.join(data, 'two-columns.pdf')
  await writeFile(file, paper())
  const q = box(page)
  await q.fill('Which column contains the repetition?')
  const viewer = page.locator('.pdf-reader')
  const press = (name) => button(viewer, name).click()
  const extract = field(viewer, 'Extracted page text')
  const zoom = viewer.getByLabel('Zoom', { exact: true })
  const goto = viewer.getByLabel('Go to page')
  const stage = button(viewer, 'Review selected passage')
  const viewport = viewer.locator('.pdf-canvas')
  const ranges = () =>
    extract.evaluate((el) => [el.selectionStart, el.selectionEnd, el.value.lastIndexOf('Repeat number.')])
  await startPdf(page)
  const pick = button(viewer, 'Choose PDF')
  await pick.press('Enter')
  await viewer.locator('.pdf-choose button:disabled').waitFor()
  assert.equal(native(pid, 'cancelPicker'), true)
  await page.waitForFunction(() => {
    const button = document.querySelector('.pdf-choose button')
    return button && !button.disabled && button === document.activeElement
  })
  await dropPdf(page, file)
  await extract.waitFor()
  const repeat = viewer.locator('.pdf-text-layer span').filter({ hasText: 'Repeat number.' })
  await repeat.nth(1).waitFor()
  const region = await repeat.nth(1).boundingBox()
  await page.mouse.move(region.x + 1, region.y + region.height / 2)
  await page.mouse.down()
  await page.mouse.move(region.x + region.width - 0.1, region.y + region.height / 2, { steps: 10 })
  await page.mouse.up()
  await page.waitForFunction(() => CSS.highlights.has('pdf-passage'))
  const [a, b, last] = await ranges()
  assert.equal(a, last)
  assert.equal(b - a, 'Repeat number.'.length)
  // Selecting a whole run can put both endpoints on the text layer itself.
  // Move between two identical strings so stale offsets cannot pass.
  for (const index of [0, 1]) {
    await repeat.nth(index).evaluate((span, backward) => {
      const parent = span.parentNode
      const i = Array.prototype.indexOf.call(parent.childNodes, span)
      getSelection().setBaseAndExtent(parent, backward ? i + 1 : i, parent, backward ? i : i + 1)
    }, index === 0)
    const start = index ? last : await extract.evaluate((el) => el.value.indexOf('Repeat number.'))
    await page.waitForFunction(
      ({ start, end }) => {
        const field = document.querySelector('.pdf-reader textarea')
        return field.selectionStart === start && field.selectionEnd === end
      },
      { start, end: start + 'Repeat number.'.length },
    )
  }
  await checkFocusHandoff(stage, '.pdf-reader', '.pdf-passage .ws-field :is(textarea,input)')
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('Review copy')
  assert.equal(await field(viewer, 'Source name').inputValue(), 'Review copy')
  assert.equal(await field(viewer, 'Passage text').inputValue(), 'Repeat number.')
  await page.keyboard.press('Escape')
  await extract.waitFor()
  assert.equal(await extract.evaluate((el) => el === document.activeElement), true)
  assert.deepEqual(await ranges(), [a, b, last])
  await viewer.getByRole('searchbox').fill('Repeat number.')
  await press('Search PDF')
  await viewer.getByText('1 of 2 matches').waitFor()
  await press('Next match')
  await viewer.getByText('2 of 2 matches').waitFor()
  assert.deepEqual(await ranges(), [a, b, last])
  const restore = await narrow(page)
  await zoom.selectOption('1.5')
  await page.waitForFunction(() => document.querySelector('.pdf-paper canvas')?.style.width === '630px')
  await viewport.evaluate((el) => el.scrollTo(120, 65))
  const center = () =>
    viewport.evaluate((el) => [
      (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    ])
  const anchor = await center()
  await zoom.selectOption('2')
  await page.waitForFunction(() => document.querySelector('.pdf-paper canvas')?.style.width === '840px')
  assert.ok((await center()).every((v, i) => Math.abs(v - anchor[i]) < 0.025))
  assert.deepEqual(await ranges(), [a, b, last])
  await viewer.getByText('2 of 2 matches').waitFor()
  await stage.click()
  const passage = field(viewer, 'Passage text')
  await passage.fill('An edited quotation')
  assert.equal(await viewer.locator('.pdf-original .ws-quote').textContent(), 'Repeat number.')
  await viewer.getByText('Edited transcription · Unverified').waitFor()
  await press('Restore extraction')
  await viewer.getByLabel('Mark extraction as uncertain').check()
  await viewer.getByText('Uncertain extraction · Unverified').waitFor()
  await viewer.getByLabel('I checked the passage against this page').check()
  await field(viewer, 'Column, figure or section').fill('Left, second occurrence')
  assert.ok(await button(viewer, 'Add PDF excerpt').isDisabled())
  await press('Cancel passage')
  const [again] = await ranges()
  assert.equal(again, last)

  // A new selection can be activated before the queued selectionchange fires.
  await stage.evaluate((action) => {
    const field = action.closest('.pdf-reader').querySelector('.pdf-extract textarea')
    const start = field.value.indexOf('LEFT observation')
    field.setSelectionRange(start, start + 'LEFT observation'.length)
    action.click()
  })
  assert.equal(await passage.inputValue(), 'LEFT observation')
  await viewer.getByLabel('I checked the passage against this page').check()
  assert.ok(await button(viewer, 'Add PDF excerpt').isEnabled())
  await press('Cancel passage')
  assert.equal(
    await extract.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
    'LEFT observation',
  )

  // Let the first native recheck return only after a newer destination exists.
  await page.evaluate(() => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      if (String(args[0]).endsWith('/check_pdf')) {
        window.fetch = normal
        await new Promise((resolve) => (window.finishPage = resolve))
      }
      return normal(...args)
    }
    const meta = document.querySelector('.pdf-meta')
    window.seenPages = []
    new MutationObserver(() => window.seenPages.push(meta.innerText)).observe(meta, {
      subtree: true,
      characterData: true,
      childList: true,
    })
  })
  await goto.selectOption('2')
  await page.waitForFunction(() => !!window.finishPage)
  assert.ok(await stage.isDisabled())
  await goto.selectOption('3')
  await page.evaluate(() => window.finishPage())
  await viewer.getByText(/Physical page 3 of 3/).waitFor()
  assert.ok(!(await page.evaluate(() => window.seenPages)).some((text) => text.includes('Physical page 2')))
  assert.equal(await stage.count(), 0)
  assert.equal(await page.evaluate(() => CSS.highlights.has('pdf-passage')), false)
  await goto.selectOption('2')
  await viewer.getByText(/Physical page 2 of 3/).waitFor()
  const run = viewer.locator('.pdf-text-layer span').filter({ hasText: 'Rotated Observation' })
  const rotated = await run.boundingBox()
  assert.ok(rotated.height > rotated.width)
  await press('Choose another PDF')
  // Only trigger the UI timer. The real local access check still runs in Rust.
  await page.evaluate(() => {
    const normal = window.setTimeout
    window.setTimeout = (fn, ms, ...rest) => {
      if (ms > 840000 && ms <= 900000) {
        window.finishPdfAccess = fn
        window.setTimeout = normal
      }
      return normal(fn, ms, ...rest)
    }
  })
  await dropPdf(page, file)
  await extract.waitFor()
  await press('Select all text')
  await stage.click()
  await passage.fill('Retain as manual text.')
  await viewer.getByLabel('I checked the passage against this page').check()
  await page.evaluate(() => window.finishPdfAccess())
  await viewer.getByRole('alert').filter({ hasText: 'PDF access expired' }).waitFor()
  assert.ok(await button(viewer, 'Add PDF excerpt').isDisabled())
  await press('Paste a passage manually')
  assert.equal(await field(page, 'Text').inputValue(), 'Retain as manual text.')
  assert.match(await field(page, 'Location (optional)').inputValue(), /Unverified · Physical page 1/)
  await page.keyboard.press('Escape')
  await startPdf(page)
  await writeFile(file, paper({ excess: true }))
  await dropPdf(page, file)
  await viewer.getByText(/extraction limit|Text extraction failed/).waitFor({ timeout: 15000 })
  assert.equal(await stage.count(), 0)
  await press('Paste a passage manually')
  assert.match(await field(page, 'Location (optional)').inputValue(), /Unverified · Physical page 1/)
  await page.keyboard.press('Escape')
  await restore()
  assert.deepEqual(await projects(page), [])
  assert.equal(await q.inputValue(), 'Which column contains the repetition?')
  await q.fill('')
  await quit()
  console.log(
    'Passed native PDF chooser dismissal, canvas selection, search, zoom anchor, edited and uncertain wording, latest-page wins, rotated text alignment, access expiry and extraction fallback.',
  )
}
