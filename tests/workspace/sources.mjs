import { modelTrigger } from '../model-picker.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { drag, native } from '../desktop-experience.mjs'
import {
  button,
  field,
  invoke,
  projects,
  history,
  box,
  table,
  seed,
  narrow,
  action,
  focused,
  checkFocusHandoff,
} from './controls.mjs'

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
  await button(dialog, 'Select record 6').press('Enter')
  assert.equal(await dialog.locator('.record-slice').textContent(), '80,0.1000,1.05625')
  await button(dialog, 'Show in Source').click()
  assert.deepEqual(
    await field(dialog, 'File contents').evaluate((el) => [el.selectionStart, el.selectionEnd]),
    [96, 113],
  )
  await button(dialog, 'Table').click()
  assert.equal(await button(dialog, 'Select record 6').getAttribute('aria-pressed'), 'true')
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
  await button(dialog, 'Select record 2').click()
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
  await button(dialog, 'Select record 1').click()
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

export async function locations(launch, quit) {
  const { page, pid, data } = await launch(true)
  const target = path.join(data, 'Independent measurements ΔQ 研究 ' + 'large lattice '.repeat(5) + '2026')
  const files = ['cold', 'warm'].map((name) => path.join(data, name, 'data.csv'))
  for (const [i, file] of files.entries()) {
    await mkdir(path.dirname(file))
    await writeFile(file, 'L,h,Q\n80,0.1000,' + (i ? '1.06000' : '1.05625'))
  }
  await button(page, 'New project').click()
  const restore = await narrow(page)
  const area = page.locator('dialog[open]')
  await field(area, 'Project name').fill('Measurements')
  await field(area, 'Research question').fill('Which sample changed?')
  const pathField = field(area, 'Project folder')
  await pathField.fill(target)
  const browse = button(area, 'Browse for Project folder')
  await browse.press('Enter')
  await area.locator('.path-field button:disabled').waitFor()
  assert.equal(native(pid, 'cancelPicker'), true)
  await area.locator('.path-field button:focus').waitFor()
  assert.equal(await pathField.inputValue(), target)
  assert.ok(
    await pathField.evaluate(
      (el) => el.clientWidth >= el.scrollWidth - 1 && el.clientHeight >= el.scrollHeight - 1,
    ),
  )
  await button(area, 'Create project').click()
  await area.getByRole('alert').waitFor()
  assert.deepEqual(await projects(page), [])
  await mkdir(target)
  await area.locator('.source-chooser').scrollIntoViewIfNeeded()
  for (const action of ['enter', 'drop']) await drag(page, action, files, '.source-chooser')
  for (let i = 1; i <= 2; i++) {
    await button(page, 'data.csv · File ' + i + ' of 2').click()
    await button(page, 'Keep full text').click()
  }
  await button(page, 'Review excerpts').click()
  assert.deepEqual(await field(area, 'Note name').evaluateAll((nodes) => nodes.map((el) => el.value)), [
    'data.csv',
    'data.csv · 2',
  ])
  assert.match(await field(area, 'Note text 1').inputValue(), /1\.05625$/)
  assert.match(await field(area, 'Note text 2').inputValue(), /1\.06000$/)
  const footer = area.locator('.file-footer')
  // Review excerpts opens a new sheet. First let it reach its resting
  // position so we measure the effect of scrolling independently.
  await area
    .locator('.dialog-sheet')
    .evaluate((sheet) => Promise.all(sheet.getAnimations().map((effect) => effect.finished.catch(() => {}))))
  const rect = await footer.boundingBox()
  const moved = await area.locator('.file-scroll').evaluate((el) => {
    const before = el.scrollTop
    el.scrollTop = before ? 0 : el.scrollHeight
    return el.scrollTop !== before
  })
  assert.ok(moved)
  assert.deepEqual(await footer.boundingBox(), rect)
  assert.ok(rect.y + rect.height < 520)
  await page.screenshot({ path: '.ui-test/desktop-file-selection.png' })
  await button(area, 'Create project').click()
  await button(page, 'Project created · View details').click()
  assert.equal(await area.locator('.location-path bdi').textContent(), target)
  await button(area, 'Back to project').click()
  const [project] = await projects(page)
  const document = (await invoke(page, 'open_project', { id: project.id })).document
  assert.ok(!JSON.stringify(document).includes('workspace-'))
  assert.deepEqual(
    document.items.slice(1).map((item) => item.summary.slice(-7)),
    ['1.05625', '1.06000'],
  )
  assert.deepEqual(await history(page, project.id), [])
  await restore()
  await quit()
  console.log(
    'Passed native folder cancellation and focus, invalid destination, duplicate file names, fixed footer, long Unicode path and independent copy details.',
  )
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
  for (let count = 2; count; count--) await button(page, 'Remove excerpt').first().press('Enter')
  assert.ok(await focused(button(page, 'Choose source folder')))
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
  assert.ok(await focused(field(page, 'Note name')))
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
  await modelTrigger(page, 'Draft model').click()
  await button(chooser, 'Codex CLI').click()
  await button(chooser, 'Enter model ID').click()
  await field(chooser, 'Model ID').fill('ui-outline')
  await button(chooser, 'Use model').click()
  if (await chooser.isVisible()) await page.keyboard.press('Escape')
  await chooser.waitFor({ state: 'hidden' })
  const calls = async () =>
    ((await readFile(path.join(bin, 'calls.log'), 'utf8').catch(() => '')).match(/^ui-outline\s*$/gm) ?? []).length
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
  assert.ok(await focused(field(page, 'Note name')))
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
  assert.equal(await readFile(path.join(bin, 'ui-outline.txt'), 'utf8'), reviewed)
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
  await button(page, 'Review installation').click()
  const approve = button(page, 'Approve project')
  assert.equal(await approve.isDisabled(), true)
  await check('I reviewed the outline and which sources will be saved').check()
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

export async function reviewChoices(launch, quit) {
  const { page, pid, data } = await launch(true)
  const folder = path.join(data, 'research')
  const target = path.join(data, 'installation')
  await mkdir(folder)
  await mkdir(target)
  const notes = [
    ['local.md', 'local file, do not send'],
    ['sent.md', 'sent file, do not keep'],
  ]
  for (const [name, value] of notes) await writeFile(path.join(folder, name), value)
  const press = (name) => button(page, name).click()
  const check = (name) => page.getByRole('checkbox', { name, exact: true })
  await press('New project')
  await field(page, 'Project name').fill('Review scope')
  await field(page, 'Project folder').fill(target)
  await field(page, 'Research question').fill('Can the controls be compared?')
  await press('Assisted')
  await dropSources(page, folder)
  for (const [name] of notes) await keepFile(page, name)
  await press('Review excerpts')
  await check('Keep sent.md in project').uncheck()
  await check('Send sent.md for outline').check()
  const text = ['local typed, do not send', 'sent typed, do not keep']
  for (let n = 1; n <= 2; n++) {
    if (n === 1)
      await checkFocusHandoff(
        button(page, 'Add excerpt'),
        '.setup-brief',
        '.brief-excerpt :is([data-note],textarea)',
      )
    else await press('Add excerpt')
    await field(page, 'Excerpt ' + n + ' title').fill('Passage ' + n)
    await field(page, 'Excerpt ' + n + ' text').fill(text[n - 1])
  }
  await press('Add excerpt')
  await press('Remove excerpt 3')
  assert.ok(await focused(field(page, 'Excerpt 2 title')))
  await check('Keep excerpt 1 in project').check()
  await check('Include excerpt 2').check()
  await press('Preview request')
  const request = await field(page, 'Initialization request').inputValue()
  const body = JSON.parse(request.split('\n\n## Research brief\n')[1])
  assert.deepEqual(
    body.sources.map((s) => s.text),
    [text[1], notes[1][1]],
  )
  assert.doesNotMatch(request, /local file,|local typed,|textSources|fileSources|workspace-/)
  assert.deepEqual(await projects(page), [])
  await press('Generate draft')
  await page.getByText(/outline links to 2/).waitFor()
  assert.equal(await button(page, 'Review installation').isDisabled(), true)
  await press('Remove excluded links')
  await press('Review installation')
  const confirm = check('I reviewed the outline and which sources will be saved')
  await confirm.check()
  const chooser = button(page, 'Browse for Project folder')
  await chooser.press('Enter')
  await page.locator('.path-field button:disabled').waitFor()
  assert.equal(native(pid, 'cancelPicker'), true)
  await page.locator('.path-field button:focus').waitFor()
  assert.equal(await field(page, 'Project folder').inputValue(), target)
  assert.equal(await confirm.isChecked(), true)
  await press('Back to draft')
  await field(page, 'Research question').fill('Revised objective')
  await press('Review installation')
  assert.equal(await confirm.isChecked(), false)
  assert.equal(await page.locator('[data-draft-calls]').getAttribute('data-draft-calls'), '1')
  await confirm.check()
  await press('Approve project')
  await button(page, 'Edit question').waitFor()
  const [project] = await projects(page)
  const doc = (await invoke(page, 'open_project', { id: project.id })).document
  assert.equal(doc.items[0].objective, 'Revised objective')
  assert.deepEqual(
    doc.items
      .filter((s) => s.kind === 'Note')
      .map((s) => s.summary)
      .sort(),
    [notes[0][1], text[0]].sort(),
  )
  assert.doesNotMatch(JSON.stringify(doc), /sent file,|sent typed,|textSources|fileSources|workspace-/)
  assert.deepEqual(await history(page, project.id), [])
  await quit()
  console.log(
    'Passed both send-only and retained-only files and typed notes, request projection, link conflicts, canceled folder, revised approval and scoped installation.',
  )
}

export async function records(launch, quit) {
  const app = await launch(true)
  const { page, data } = app
  const p = await seed(app)
  const runs = await history(page, p.id)
  const d = page.getByRole('dialog', { name: 'Select text to attach' })
  const hit = (name) => button(d, name)
  const select = (n) => hit('Select record ' + n)
  const text = d.locator('.record-slice')
  const file = path.join(data, 'research.csv')
  async function inspect(value) {
    await writeFile(file, value)
    for (const stage of ['enter', 'drop']) await drag(page, stage, [file], '.ask-box')
    await hit('research.csv').click()
    await hit('Table').click()
    assert.ok(await hit('Keep records').isDisabled())
  }
  async function leave() {
    await page.keyboard.press('Escape')
    await d.waitFor({ state: 'hidden' })
  }
  const revision = d.locator('.record-options .file-fingerprint small')
  await inspect(table)
  const initial = await revision.textContent()
  assert.equal(await d.getByRole('columnheader').count(), 4)
  assert.equal(await d.getByRole('rowheader').count(), 6)
  await select(1).press('End')
  assert.ok(await focused(select(6)))
  assert.equal(await d.locator('tr[data-selected=true]').count(), 0)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  assert.equal(await text.textContent(), '10,0.0125,1.05625')
  await page.keyboard.press('Shift+ArrowDown')
  assert.equal(await text.textContent(), table.slice(table.indexOf('10,0.0125')))
  assert.equal(await d.locator('tr[data-selected=true]').count(), 2)
  await page.keyboard.press('Shift+ArrowUp')
  assert.equal(await text.textContent(), '10,0.0125,1.05625')
  await select(6).click()
  assert.equal(await text.textContent(), '80,0.1000,1.05625')
  await d.getByLabel('First record', { exact: true }).fill('7')
  await d.getByRole('alert').waitFor()
  assert.ok(await hit('Keep records').isDisabled())
  await leave()
  const changed = table.replace(/1\.05625$/, '1.06000')
  await inspect(changed)
  assert.notEqual(await revision.textContent(), initial)
  await select(5).click()
  assert.equal(await text.textContent(), '10,0.0125,1.05625')
  await select(6).click()
  assert.equal(await text.textContent(), '80,0.1000,1.06000')
  await hit('Show in Source').click()
  await page.waitForFunction(() => document.querySelector('[aria-label="File contents"]').selectionStart === 96)
  assert.equal(await field(d, 'File contents').inputValue(), changed)
  await leave()
  const broken = 'L,h,Q\n80,0.1000,1.05625\n80,0.2\n10,0.0125,1.05625'
  await inspect(broken)
  await d.getByRole('alert').filter({ hasText: 'Uneven column count at line 3' }).waitFor()
  await hit('Review original text').click()
  assert.equal(await field(d, 'File contents').inputValue(), broken)
  await leave()
  await inspect('Time (s),Q\n0,1\nTime (s),Q\n1,1')
  await d.getByRole('cell', { name: /Repeated header/ }).waitFor()
  await select(3).click()
  assert.equal(await text.textContent(), '1,1')
  await d.getByLabel('First record is a header').uncheck()
  assert.ok(await hit('Keep records').isDisabled())
  await select(4).click()
  assert.equal(await text.textContent(), '1,1')
  await leave()
  await inspect(('1,'.repeat(24) + '1\n').repeat(2))
  await d.getByRole('alert').filter({ hasText: '25 columns' }).waitFor()
  assert.equal(await d.getByRole('table').count(), 0)
  await leave()

  await action(page, 'larger text')
  await page.getByLabel('Reading size').selectOption('22')
  await button(page, 'Apply reading').click()
  await page.keyboard.press('Escape')
  const restore = await narrow(page)
  const dataRows = Array.from({ length: 503 }, (_, n) =>
    [String(n), '-1.0000', '+0.001', '1.2000', '007', '0.0040', '2.1e-009', 'Ω'].join(','),
  )
  await inspect(['Measurement (s),a,b,c,d,e,f,unit', ...dataRows].join('\n'))
  await d.getByText(/503 records · 8 columns · 4 omitted/).waitFor()
  const scroller = d.locator('.table-scroll')
  const cell = scroller.locator('tbody td').first()
  assert.equal(await cell.evaluate((el) => getComputedStyle(el).fontSize), '22px')
  assert.equal(await cell.evaluate((el) => getComputedStyle(el).textAlign), 'right')
  await select(1).press('End')
  await page.keyboard.press('Enter')
  assert.equal(await text.textContent(), dataRows[498])
  await scroller.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  const bounded = await scroller.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const active = el.querySelector('[aria-pressed=true]').getBoundingClientRect()
    const first = el.querySelector('thead th').getBoundingClientRect()
    return [
      el.scrollLeft > 0,
      el.scrollTop > 0,
      active.left >= rect.left && active.right <= rect.right,
      first.top >= rect.top && active.top >= first.bottom - 1,
      active.bottom <= rect.bottom + 1,
    ]
  })
  assert.ok(bounded.every(Boolean), JSON.stringify(bounded))
  assert.ok(await hit('Keep records').isEnabled())
  assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await leave()
  await restore()
  assert.deepEqual(await history(page, p.id), runs)
  await quit()
  console.log(
    'Passed header-independent record numbers, isolated correction, deliberate selection, exact repeated rows, malformed fallback, wide 22 px table and sticky controls.',
  )
}
