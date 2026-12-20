import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { drag } from '../desktop-experience.mjs'
import { button, field, invoke, projects, history, box, table, seed } from './controls.mjs'

export async function tables(launch, quit) {
  const app = await launch(true)
  const { page, data } = app
  const p = await seed(app)
  const dialog = page.getByRole('dialog', { name: 'Select text to attach' })
  async function show(name, text) {
    const file = path.join(data, name)
    await writeFile(file, text)
    for (const type of ['enter', 'drop']) await drag(page, type, [file], '.ask-box')
    await button(dialog, name).click()
    await button(dialog, 'Table').click()
    return file
  }
  const normalized = table.replaceAll('\n', '\r\n')
  await show('points.csv', '\ufeff' + normalized)
  await button(dialog, 'Select record 7').press('Enter')
  assert.equal(await dialog.locator('.record-slice').textContent(), '80,0.1000,1.05625')
  await button(dialog, 'Show in Source').click()
  assert.deepEqual(
    await field(dialog, 'File contents').evaluate((el) => [el.selectionStart, el.selectionEnd]),
    [96, 113],
  )
  await button(dialog, 'Table').click()
  await button(dialog, 'Select record 7').click()
  await dialog.getByLabel('Include header as a separate excerpt').check()
  assert.deepEqual(await dialog.locator('.record-slice').allTextContents(), ['L,h,Q', '80,0.1000,1.05625'])
  await button(dialog, 'Keep records').click()
  await dialog.getByText('Selected · 2').waitFor()
  await button(dialog, 'Attach selection').click()
  await box(page).fill('Which physical row?')
  const request = page.locator('.rendered-request')
  await request.filter({ hasText: 'Lines 7–7' }).waitFor({ state: 'attached' })
  assert.ok((await request.textContent()).includes('Lines 1–1'))
  for (let n = 0; n < 2; n++) await button(page, 'Remove points.csv').first().click()
  const row = 'α\t"two\nlines"\t1.06000'
  await show('rows.tsv', 'x\tvalue\tQ\n' + row + '\n' + row + '\n')
  await button(dialog, 'Select record 3').click()
  assert.equal(await dialog.locator('.record-slice').textContent(), row)
  await button(dialog, 'Keep records').click()
  await dialog.getByText(/Lines 4–5/).waitFor()
  await button(dialog, 'Attach selection').click()
  await request.filter({ hasText: 'Lines 4–5' }).waitFor({ state: 'attached' })
  assert.ok((await request.textContent()).includes(row))
  await button(page, 'Remove rows.tsv').click()
  const raw = '01;"a""b";;1.06000 '
  const file = await show('europe.csv', 'id;name;note;Q\n' + raw)
  await dialog.getByLabel('Delimiter', { exact: true }).selectOption(';')
  await button(dialog, 'Select record 2').click()
  assert.equal(await dialog.locator('.record-slice').textContent(), raw)
  await button(dialog, 'Keep records').click()
  await button(dialog, 'Attach selection').click()
  await request.filter({ hasText: 'europe.csv' }).waitFor({ state: 'attached' })
  await writeFile(file, 'changed')
  await button(page, 'Send').click()
  await page
    .getByText(/A selected file changed/)
    .first()
    .waitFor()
  assert.equal((await history(page, p.id)).length, 1)
  await button(page, 'Remove europe.csv').click()
  await box(page).fill('')
  await quit()
  console.log(
    'Passed CSV and TSV controls, canonical Unicode offsets, repeated multiline record, semicolon, precision, separate header and stale-file rejection.',
  )
}

async function dropSources(page, folder) {
  await page.locator('.source-chooser').scrollIntoViewIfNeeded()
  for (const type of ['enter', 'drop']) await drag(page, type, [folder], '.source-chooser')
  await page.getByRole('dialog', { name: 'Select project excerpts' }).waitFor()
}

async function keepFile(page, name, passage) {
  await page.locator('.candidate button').filter({ hasText: name }).click()
  if (!passage) await button(page, 'Keep full text').click()
  else {
    const fieldArea = field(page, 'File contents')
    const index = (await fieldArea.inputValue()).indexOf(passage)
    assert.ok(index >= 0)
    await fieldArea.evaluate((el, [i, n]) => el.setSelectionRange(i, i + n), [index, passage.length])
    await button(page, 'Keep selected text').click()
  }
}

export async function manual(launch, quit) {
  const { page, data } = await launch(true)
  const folder = path.join(data, 'research')
  const target = path.join(data, 'output')
  const longer = path.join(data, 'deep')
  await mkdir(folder)
  await mkdir(target)
  await mkdir(path.join(longer, ...Array(12).fill('sub')), { recursive: true })
  const file = path.join(folder, 'data.csv')
  await writeFile(file, 'name,Q\r\nα,1.06000\r\nβ,2.1')
  await writeFile(path.join(folder, 'paper.md'), 'First line\nsource Ω\nOMIT_WORDS')
  await writeFile(path.join(folder, 'sibling.txt'), 'UNSELECTED_SIBLING')
  await writeFile(path.join(folder, 'large.md'), 'x'.repeat(500001))
  await writeFile(path.join(folder, 'opaque.bin'), 'File')
  await button(page, 'New project').click()
  await dropSources(page, longer)
  await page.getByText(/^Incomplete listing/).waitFor()
  await button(page, 'Cancel').click()
  await field(page, 'Project name').fill('Observed values')
  await field(page, 'Research question').fill('Why did the row change?')
  async function pick(both) {
    await dropSources(page, folder)
    await page.getByText(/^Selected · 0/).waitFor()
    await page.getByText(/Over 500 KB/).waitFor()
    await page.getByText(/Unsupported format/).waitFor()
    if (both) await keepFile(page, 'paper.md', 'source Ω')
    await keepFile(page, 'data.csv', both ? 'α,1.06000' : 'α,1.07000')
    await button(page, 'Review excerpts').click()
  }
  await pick(true)
  await button(page, 'Cancel').click()
  await button(page, 'Discard draft').click()
  assert.deepEqual(await projects(page), [])
  await button(page, 'New project').click()
  await field(page, 'Project name').fill('Observed values')
  await field(page, 'Research question').fill('Keep this question')
  await pick(true)
  await field(page, 'Note name').first().fill('Selected passage')
  await field(page, 'Project folder').fill(folder)
  await button(page, 'Create project').click()
  await page.getByText(/Choose a separate project folder outside/).waitFor()
  await field(page, 'Project folder').fill(target)
  await writeFile(file, 'name,Q\r\nα,1.07000\r\nβ,2.1')
  await button(page, 'Create project').click()
  await page.getByText(/A selected file changed/).waitFor()
  assert.deepEqual(await projects(page), [])
  assert.equal(await field(page, 'Note name').first().inputValue(), 'Selected passage')
  await button(page, 'Remove excerpt').last().click()
  await pick(false)
  assert.equal(await field(page, 'Research question').inputValue(), 'Keep this question')
  await button(page, 'Create project').evaluate((el) => {
    el.click()
    el.click()
  })
  await button(page, 'Edit question').waitFor()
  const list = await projects(page)
  assert.equal(list.length, 1)
  const id = list[0].id
  const doc = (await invoke(page, 'open_project', { id })).document
  assert.equal(doc.items.length, 3)
  assert.deepEqual(
    doc.items.slice(1).map((i) => [i.title, i.summary]),
    [
      ['Selected passage', 'source Ω'],
      ['data.csv', 'α,1.07000'],
    ],
  )
  assert.deepEqual(
    doc.links.map((l) => l.locator),
    ['research/paper.md · Lines 2–2', 'research/data.csv · Lines 2–2'],
  )
  const destination = path.join(data, 'export.json')
  await invoke(page, 'export_project', { id, destination })
  const json = await readFile(destination, 'utf8')
  assert.doesNotMatch(
    json,
    /OMIT_WORDS|UNSELECTED_SIBLING|sibling.txt|token|digest|workspace-[a-zA-Z0-9]+|opaque.bin|2\.1"/,
  )
  assert.match(json, /α,1\.07000/)
  assert.equal(await readFile(file, 'utf8'), 'name,Q\r\nα,1.07000\r\nβ,2.1')
  assert.deepEqual(await history(page, id), [])
  await quit()
  const reopened = await launch()
  assert.deepEqual((await invoke(reopened.page, 'open_project', { id })).document, doc)
  await quit()
  console.log(
    'Passed incomplete folder inspection, manual review, cancellation, stale recheck, separate output, one creation, restart and export.',
  )
}

export async function assisted(launch, quit) {
  const { page, data, bin } = await launch(true)
  const folder = path.join(data, 'research'),
    target = path.join(data, 'created')
  await mkdir(folder)
  await mkdir(target)
  const file = path.join(folder, 'changed.csv')
  const protectedFile = path.join(folder, 'local.md')
  await writeFile(file, 'L,Q\n10,1.06000\nexcluded-footer')
  await writeFile(protectedFile, 'Local-only working notes')
  await writeFile(path.join(folder, 'sibling.txt'), 'DO NOT SEND OR KEEP')
  await button(page, 'New project').click()
  await field(page, 'Project name').fill('Assisted selection')
  await field(page, 'Project folder').fill(target)
  await field(page, 'Research question').fill('What can we infer from paired data?')
  await dropSources(page, folder)
  await keepFile(page, 'local.md')
  await keepFile(page, 'changed.csv', '10,1.06000')
  await button(page, 'Review excerpts').click()
  await button(page, 'Assisted').click()
  const check = (name) => page.getByRole('checkbox', { name, exact: true })
  const send = check('Send changed.csv for outline')
  assert.ok(!(await send.isChecked()))
  assert.ok(await check('Keep local.md in project').isChecked())
  await button(page, 'Manual').click()
  assert.equal(await field(page, 'Note name').count(), 2)
  await button(page, 'Assisted').click()
  await send.check()
  const chooser = page.locator('[data-model-picker-content]')
  await button(page, 'Draft model').click()
  await button(chooser, 'Codex CLI').click()
  await button(chooser, 'Enter model ID').click()
  await field(chooser, 'Model ID').fill('ui-outline')
  await button(chooser, 'Use model').click()
  if (await chooser.isVisible()) await page.keyboard.press('Escape')
  await chooser.waitFor({ state: 'hidden' })
  const calls = async () =>
    ((await readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')).match(/^ui-outline\s*$/gm) ?? [])
      .length
  const initial = await calls()
  async function preview(expected) {
    await button(page, 'Preview request').click()
    const text = await field(page, 'Initialization request').inputValue()
    const brief = JSON.parse(text.split('\n\n## Research brief\n')[1])
    assert.equal(brief.sources.length, 1)
    const source = brief.sources[0]
    assert.equal(source.text, expected)
    assert.match(source.locator, /changed.csv · Lines 2–2/)
    assert.deepEqual(Object.keys(source).sort(), ['id', 'kind', 'locator', 'text', 'title'])
    assert.doesNotMatch(
      text,
      /local\.md|Local-only|sibling|DO NOT SEND|excluded-footer|binding|fileSources|token|digest|[A-Z]:\\\\/,
    )
    await page.getByText('local.md · Omitted from request · Keep as note').waitFor()
    const response = {
      sections: [
        {
          id: 'root',
          title: 'Proposed outline',
          purpose: 'Read this file',
          parentId: null,
          sourceIds: [source.id],
          question: 'What remains unknown?',
          hypothesis: 'Proposed claim',
          tasks: [{ id: 'first-task', title: 'Investigate that claim', details: '' }],
        },
      ],
    }
    await writeFile(path.join(bin, 'ui-outline.json'), JSON.stringify(response))
    return text
  }
  await preview('10,1.06000')
  await writeFile(file, 'L,Q\n10,1.07000\nexcluded-footer')
  await button(page, 'Generate draft').click()
  await page.getByText(/A selected file changed/).waitFor()
  assert.equal(await calls(), initial)
  assert.equal(await page.locator('[data-draft-calls]').getAttribute('data-draft-calls'), '0')
  await button(page, 'Remove changed.csv').click()
  await dropSources(page, folder)
  await keepFile(page, 'changed.csv', '10,1.07000')
  await button(page, 'Review excerpts').click()
  await send.check()
  const reviewed = await preview('10,1.07000')
  await button(page, 'Back to brief').click()
  assert.equal(await calls(), initial)
  assert.equal(reviewed, await preview('10,1.07000'))
  await button(page, 'Generate draft').evaluate((el) => {
    el.click()
    el.click()
  })
  const editor = page.locator('.draft-editor')
  await editor.waitFor()
  assert.equal(await calls(), initial + 1)
  assert.equal((await readFile(path.join(bin, 'ui-outline.txt'), 'utf8')).replaceAll('\r', ''), reviewed)
  await field(editor, 'Section comment').fill('First version edits')
  await button(page, 'Back to brief').click()
  await check('Keep changed.csv in project').uncheck()
  await field(page, 'Constraints').fill('Second proposal only')
  await preview('10,1.07000')
  await button(page, 'Regenerate draft').click()
  await editor.waitFor()
  assert.equal(await calls(), initial + 2)
  await page.getByText(/outline links to 1 file/).waitFor()
  await button(page, 'Remove excluded links').click()
  await page.getByText('Original request for this version').click()
  assert.match(await field(page, 'Original initialization request').inputValue(), /Second proposal only/)
  await page.getByRole('combobox', { name: 'Draft version' }).selectOption('0')
  assert.equal(await field(editor, 'Section comment').inputValue(), 'First version edits')
  assert.equal(await field(page, 'Original initialization request').inputValue(), reviewed)
  const approve = button(page, 'Approve project')
  assert.equal(await approve.isDisabled(), true)
  await check('I reviewed the outline and which file notes will be saved').check()
  await writeFile(protectedFile, 'New unreviewed content')
  await approve.click()
  await page.getByText(/A selected file changed/).waitFor()
  assert.deepEqual(await projects(page), [])
  await writeFile(protectedFile, 'Local-only working notes')
  await approve.evaluate((el) => {
    el.click()
    el.click()
  })
  await button(page, 'Edit question').waitFor()
  const list = await projects(page)
  assert.equal(list.length, 1)
  const id = list[0].id
  const doc = (await invoke(page, 'open_project', { id })).document
  assert.equal(doc.items.filter((i) => i.kind === 'Note').length, 2)
  const serialized = JSON.stringify(doc)
  assert.match(serialized, /Local-only working notes/)
  assert.match(serialized, /First version edits/)
  assert.match(serialized, /10,1.07000/)
  assert.match(serialized, /changed.csv · Lines 2–2/)
  assert.doesNotMatch(
    serialized,
    /Second proposal only|DO NOT SEND|excluded-footer|sibling|binding|digest|token|[A-Z]:\\\\/,
  )
  assert.ok(doc.items.flatMap((i) => i.tasks).every((t) => !t.done && !t.selected))
  assert.equal(await calls(), initial + 2)
  await quit()
  const reopened = (await launch()).page
  assert.deepEqual((await invoke(reopened, 'open_project', { id })).document, doc)
  assert.deepEqual(await history(reopened, id), [])
  assert.equal(await calls(), initial + 2)
  await quit()
  console.log(
    'Passed independent Assisted file choices, exact requests and call count, stale input and installation checks, alternatives, edits and restart.',
  )
}
