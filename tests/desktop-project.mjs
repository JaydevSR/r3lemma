import assert from 'node:assert/strict'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'vite'
import { testEvidence, checkEvidenceReopened } from './desktop-evidence.mjs'
import { testTree, checkTreeReopened } from './desktop-tree.mjs'
import { testReview, checkReviewReopened } from './desktop-review.mjs'
import { testVersions, checkVersionsReopened } from './desktop-versions.mjs'
import { testRework, checkReworkReopened } from './desktop-rework.mjs'
import { testBatch, checkBatchReopened } from './desktop-batch.mjs'

// Bundle the same fixture as the browser without booting the HTTP service.
export async function pilot() {
  const [bundle] = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry: 'src/example.ts', formats: ['es'] } },
  })
  const code = Buffer.from(bundle.output[0].code).toString('base64')
  const { example } = await import('data:text/javascript;base64,' + code)
  const data = example()
  const root = data.items[0]
  root.contextIds = ['dataset', 'delta']
  root.comments.push({
    id: 'legacy',
    created: data.updated,
    body: 'Keep comparisons local.',
    anchor: 'General',
    quote: '',
    resolved: false,
    kind: 'instruction',
  })
  const task = data.items.find((i) => i.id === 'manuscript').tasks[0]
  Object.assign(task, {
    selected: true,
    depth: 'Detailed analysis',
    details: 'Compare discretization errors',
    result: 'Prior notes',
  })
  data.items.find((i) => i.id === 'dataset').filePath = 'managed/missing.csv'
  return JSON.parse(JSON.stringify(data))
}

const button = (where, name) => where.getByRole('button', { name, exact: true })
const dialog = (page) => page.locator('dialog[open]')
const click = (page, name) => button(dialog(page), name).click()
const fill = (page, name, value) => dialog(page).getByRole('textbox', { name, exact: true }).fill(value)
const saved = (page) => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
const projects = (page) => page.locator('.project-list .project')
const choose = async (page, folder) => {
  await projects(page).filter({ hasText: folder }).click()
  await projects(page).filter({ hasText: folder }).and(page.locator('.is-active')).waitFor()
  await saved(page)
}

async function exported(page, file) {
  await button(page, 'Export JSON').click()
  await fill(page, 'New JSON file', file)
  await click(page, 'Export JSON')
  await click(page, 'Done')
  return JSON.parse(await readFile(file, 'utf8'))
}

async function find(page, query, expected) {
  await page.keyboard.press('Control+k')
  await fill(page, 'Find in project', query)
  const rows = page.locator('.project-hits button')
  if (!expected) {
    await dialog(page).getByText('No matching items.').waitFor()
    await page.keyboard.press('Escape')
    return
  }
  await rows.filter({ hasText: expected }).first().waitFor()
  return rows
}

async function searchWorkflow(page) {
  const rows = await find(page, 'NIST/SEMATECH', 'Full factorial designs')
  assert.equal(await rows.count(), 2)
  await page.keyboard.press('ArrowDown')
  const match = await rows.nth(1).locator('strong').innerText()
  await page.screenshot({ path: '.ui-test/desktop-search.png' })
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: match, exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.tree-map:focus').waitFor()
  await find(page, 'ΔQ(L,h) ± * "3.2"', null)
  await find(page, 'discretization errors', 'Manuscript')
  await click(page, 'Rebuild index')
  await page.locator('.project-hits button').filter({ hasText: 'Manuscript' }).waitFor()
  await page.keyboard.press('Escape')
  await button(page, 'References').click()
  await button(page, 'Link A glossary of DOE terminology').click()
  await dialog(page)
    .locator('.kg-links .ws-row')
    .filter({ hasText: 'Crossed factors' })
    .getByTitle('Edit link')
    .click()
  await dialog(page).locator('[name=locator]').fill('Appendix F.42')
  await click(page, 'Save link')
  await saved(page)
  await find(page, 'Crossed factors', null)
  const edited = await find(page, 'Appendix F.42', 'Study design')
  await edited.filter({ hasText: 'Appendix F' }).click()
  await page.getByRole('dialog', { name: 'Study design' }).waitFor()
  await button(page, 'Close node').click()
  await page.locator('.kg-ref-row').first().waitFor()
  await button(page, 'Project tree').click()
  await page.locator('[data-section-id="methods"] .node-main[aria-current="true"]').waitFor()
}

export async function testProject(page, directory, locationsOnly = false) {
  const source = path.join(directory, 'workspace.json')
  const imported = path.join(directory, 'pilot')
  const restored = path.join(directory, 'copy')
  const backup = path.join(directory, 'backup')
  const damaged = path.join(directory, 'damaged')
  for (const dir of [imported, restored, backup]) await mkdir(dir)
  const data = await pilot()
  const other = await pilot()
  other.title = other.items[0].title = 'Excluded pilot'
  const original = JSON.stringify({ rev: 4, projects: [other, data] })
  await writeFile(source, original)
  const count = await projects(page).count()
  const invalid = path.join(directory, 'invalid.json')
  for (const [problem, change] of [
    ['Duplicate', (project) => project.items.push(project.items[0])],
    [
      'Cycle',
      (project) => {
        project.items.find((item) => item.id === 'results').parentId = 'effects'
      },
    ],
    [
      'Broken link',
      (project) => {
        project.links[0].to = 'missing'
      },
    ],
  ]) {
    const broken = structuredClone(data)
    change(broken)
    const bytes = JSON.stringify(broken)
    await writeFile(invalid, bytes)
    await button(page, 'Import project').click()
    await fill(page, 'Project or workspace JSON', invalid)
    await click(page, 'Preview import')
    await fill(page, 'Destination folder', imported)
    await click(page, 'Import project')
    await dialog(page).getByRole('alert').filter({ hasText: problem }).waitFor()
    await click(page, 'Cancel')
    assert.equal(await projects(page).count(), count)
    assert.equal(await readFile(invalid, 'utf8'), bytes)
    assert.deepEqual(await readdir(imported), [])
  }
  await button(page, 'Import project').click()
  await fill(page, 'Project or workspace JSON', source)
  await click(page, 'Preview import')
  await fill(page, 'Destination folder', imported)
  await fill(page, 'Project or workspace JSON', invalid)
  assert.equal(await dialog(page).getByLabel('Project to import').count(), 0)
  assert.equal(await dialog(page).getByLabel('Destination folder', { exact: true }).count(), 0)
  assert.equal(await button(dialog(page), 'Import project').count(), 0)
  await fill(page, 'Project or workspace JSON', source)
  await click(page, 'Preview import')
  await dialog(page).getByLabel('Project to import').selectOption({ label: data.title })
  assert.equal(await dialog(page).getByLabel('Destination folder', { exact: true }).inputValue(), '')
  await dialog(page).getByText(data.items[0].objective).waitFor()
  await fill(page, 'Destination folder', imported)
  await click(page, 'Import project')
  await page.getByRole('heading', { name: data.items[0].objective }).waitFor()
  assert.equal(await projects(page).count(), count + 1)
  assert.equal(await readFile(source, 'utf8'), original)
  await button(page, 'Project imported · View details').click()
  assert.deepEqual(await dialog(page).locator('bdi').allTextContents(), [source, imported])
  await click(page, 'Back to project')
  await button(page, 'Export JSON').click()
  await fill(page, 'New JSON file', source)
  await click(page, 'Export JSON')
  await dialog(page).getByRole('alert').filter({ hasText: 'unused file name' }).waitFor()
  assert.equal(await readFile(source, 'utf8'), original)
  await click(page, 'Cancel')
  const copy = await exported(page, path.join(directory, 'export.json'))
  assert.notEqual(copy.id, data.id)
  assert.deepEqual(copy, { ...data, id: copy.id })
  console.log('Verified selected import and normalized export.')
  await mkdir(path.join(imported, 'managed'))
  await writeFile(path.join(imported, 'managed', 'sample.csv'), 'L,Q\n10,1.1')
  await button(page, 'Back up project').click()
  await fill(page, 'Destination folder', backup)
  await click(page, 'Back up project')
  await dialog(page).getByText('managed/missing.csv').waitFor()
  await dialog(page).getByText('experiments/finite-size/brief.md').waitFor()
  await page.screenshot({ path: '.ui-test/desktop-backup.png' })
  await click(page, 'Done')
  await cp(backup, damaged, { recursive: true })
  await writeFile(path.join(damaged, 'project.sqlite3'), 'interrupted')
  await button(page, 'Restore backup').click()
  await fill(page, 'Backup folder', damaged)
  await fill(page, 'Destination folder', restored)
  await click(page, 'Restore backup')
  await dialog(page).getByRole('alert').filter({ hasText: 'checksum' }).waitFor()
  assert.equal(await projects(page).count(), count + 1)
  assert.deepEqual(await readdir(restored), [])
  await fill(page, 'Backup folder', backup)
  await click(page, 'Restore backup')
  await dialog(page).waitFor({ state: 'hidden' })
  assert.equal(await projects(page).count(), count + 2)
  assert.equal(await readFile(path.join(restored, 'managed', 'sample.csv'), 'utf8'), 'L,Q\n10,1.1')
  await button(page, 'Backup restored · View details').click()
  assert.deepEqual(await dialog(page).locator('bdi').allTextContents(), [backup, restored])
  await click(page, 'Back to project')
  const recovered = await exported(page, path.join(directory, 'restored.json'))
  assert.notEqual(recovered.id, copy.id)
  assert.deepEqual(recovered, { ...copy, id: recovered.id })
  await button(page, 'Edit question').click()
  await fill(page, 'Research question', 'Independent recovery?')
  await click(page, 'Save changes')
  await page.getByRole('heading', { name: 'Independent recovery?' }).waitFor()
  await choose(page, imported)
  await page.getByRole('heading', { name: data.items[0].objective }).waitFor()
  await page.screenshot({ path: '.ui-test/desktop-pilot.png' })
  console.log('Verified backup, damaged restore and independent copy.')
  if (locationsOnly) return
  await testEvidence(page)
  console.log('Verified evidence and citations.')
  await searchWorkflow(page)
  console.log('Verified project search and updated locator.')
  await testTree(page)
  console.log('Verified tree edits, navigation, annotations and history.')
  await testVersions(page, directory)
  console.log('Verified recorded file versions and finding associations.')
  await testRework(page)
  console.log('Verified scoped rework, partial and malformed replies, protected fields and concurrent edits.')
  await choose(page, restored)
  await testReview(page, restored)
  await testBatch(page, directory, await pilot())
}

export async function checkProjectReopened(page, directory) {
  await choose(page, path.join(directory, 'copy'))
  await page.getByRole('heading', { name: 'Independent recovery?' }).waitFor()
  await find(page, 'Appendix F.42', null)
  await checkReviewReopened(page)
  await choose(page, path.join(directory, 'pilot'))
  await button(page, 'Review batch · 1').waitFor()
  await checkTreeReopened(page)
  await checkVersionsReopened(page, directory)
  await checkReworkReopened(page)
  console.log('Verified rework history, remaining feedback and saved suggestions after restart.')
  await checkEvidenceReopened(page)
  await find(page, 'Crossed factors', null)
  await find(page, 'Appendix F.42', 'Study design')
  await page.keyboard.press('Escape')
  console.log('Verified tree order, feedback, citation counts, search isolation and edited locators after restart.')
  await choose(page, path.join(directory, 'batch'))
  await checkBatchReopened(page)
}
