import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const call = (page, command, args = {}) =>
  page.evaluate(([cmd, args]) => window.__TAURI_INTERNALS__.invoke(cmd, args), [command, args])
const folder = (dir) => path.join(dir, 'review-pilot')
const saved = (page) => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
export async function testInbox(page, dir, data) {
  const item = page.locator('.ins-modal')
  const source = path.join(dir, 'review-pilot.json')
  const find = (id) => data.items.find((i) => i.id === id)
  for (const i of data.items) for (const task of i.tasks) task.selected = false
  find('dataset').summary += ' · PRIVATE-EXCERPT'
  await mkdir(folder(dir))
  await writeFile(source, JSON.stringify(data))
  await button(page, 'Import project').click()
  const modal = page.locator('dialog[open]')
  await modal.getByLabel('Project or workspace JSON', { exact: true }).fill(source)
  await button(modal, 'Preview import').click()
  await modal.getByLabel('Destination folder', { exact: true }).fill(folder(dir))
  await button(modal, 'Import project').click()
  await button(page, 'Knowledge graph').click()
  async function graph(id) {
    await button(page, 'Fit graph').click()
    await page.locator('.kg-point[data-id="' + id + '"]').click()
    await item.waitFor()
  }
  async function close() {
    await button(item, 'Close node').click()
    await item.waitFor({ state: 'hidden' })
  }
  async function confirm(id, input) {
    const finding = id === 'finding'
    const panel = item
      .locator('details.review-box')
      .filter({ hasText: finding ? 'Claim and evidence' : 'Passage dependencies' })
      .first()
    await panel.locator('summary').first().click()
    await button(panel, finding ? 'Edit claim and evidence' : 'Edit dependencies').click()
    if (finding)
      await panel
        .getByLabel('Assumptions', { exact: true })
        .fill('Endpoint comparison only <script>Ω</script>')
    const link = data.links.find((l) => l.to === input && l.from === id)
    await panel.locator('select').selectOption('link-' + link.id)
    if (!finding) await panel.getByLabel(/Quote from/).fill(find(id).summary)
    await button(panel, 'Confirm dependency').click()
    await button(panel, 'Save review details').click()
    await saved(page)
    await close()
  }
  await graph('finding')
  await confirm('finding', 'dataset')
  await button(page, 'Project tree').click()
  for (const id of ['controlled', 'effects', 'limits', 'discussion']) {
    await page.locator('[data-section-id="' + id + '"] .node-main').click()
    await confirm(id, id === 'controlled' ? 'dataset' : 'finding')
  }
  await button(page, 'Knowledge graph').click()
  await graph('dataset')
  await button(item, 'Edit node').click()
  await item
    .getByRole('textbox', { name: 'Current understanding' })
    .fill('At L = 80, h = 0.1, corrected Q is 1.06000.')
  await button(item, 'Save changes').click()
  await saved(page)
  await close()
  await button(page, 'Review inbox').click()
  await modal.getByText('1 open concern', { exact: true }).waitFor()
  await modal.locator('summary').filter({ hasText: 'Simulation table' }).first().click()
  const target = modal.getByLabel('Review target')
  const choices = await target.locator('option').allTextContents()
  assert.equal(choices.length, 5)
  assert.ok(!choices.some((t) => t.includes('Initial data')))
  for (const id of ['controlled', 'effects', 'limits', 'discussion', 'finding']) {
    const index = choices.findIndex((s) => s.includes(find(id).title))
    assert.ok(index >= 0, id)
    await target.selectOption({ index })
    const keep = ['finding', 'discussion'].includes(id)
    await modal.getByLabel('Decision', { exact: true }).selectOption(keep ? 'Keep wording' : 'Needs revision')
    await modal
      .getByRole('textbox', { name: keep ? 'Reason' : 'Proposed change' })
      .fill(keep ? 'Size alone cannot explain this.' : 'Recheck the corrected endpoints.')
    await button(modal, 'Record decision').click()
    await saved(page)
  }
  await modal.getByText('3 awaiting a decision', { exact: true }).waitFor()
  await page.screenshot({ path: '.ui-test/desktop-inbox.png' })
  await button(modal, 'Both inputs affect Q').first().click()
  await item.getByText('Raise objection', { exact: true }).click()
  await item.getByRole('textbox', { name: 'Objection', exact: true }).fill('Separate calibration concern')
  await button(item, 'Save objection').click()
  await saved(page)
  await item.getByText('Export offline review', { exact: true }).click()
  await button(item, 'Preview HTML').click()
  const preview = item.frameLocator('iframe')
  await preview.getByRole('heading', { name: 'Both inputs affect Q' }).waitFor()
  assert.equal(await preview.locator('script').count(), 0)
  const html = await item.locator('iframe').getAttribute('srcdoc')
  assert.ok(
    html.includes('Ω') && !html.includes('PRIVATE-EXCERPT') && !html.includes('Separate calibration concern'),
  )
  await close()
  await modal.getByText('2 open concerns', { exact: true }).waitFor()
  await button(modal, 'Close dialog').click()
  const id = (await call(page, 'list_projects')).find((p) => p.folder === folder(dir)).id
  const { document, revision } = await call(page, 'open_project', { id })
  assert.equal((await call(page, 'run_history', { id })).length, 0)
  const finding = document.items.find((i) => i.id === 'finding')
  assert.equal(finding.assessment.inputs[0].source, 'dataset')
  const backup = path.join(dir, 'review-backup'),
    restored = path.join(dir, 'review-restored')
  await mkdir(backup)
  await mkdir(restored)
  await call(page, 'backup_project', { id, folder: backup })
  const copy = await call(page, 'restore_project', { source: backup, folder: restored })
  assert.deepEqual(copy.document.items.find((i) => i.id === 'finding').reviewLog, finding.reviewLog)
  const exported = path.join(dir, 'review-copy.json')
  await call(page, 'export_project', { id, destination: exported })
  assert.equal(
    JSON.parse(await readFile(exported, 'utf8')).items.find((i) => i.id === 'finding').assessment.claim,
    finding.assessment.claim,
  )
  const record = {
    id,
    revision,
    finding: finding.id,
    title: finding.title,
    sections: [
      ['Claim', finding.assessment.claim],
      ['Correction', '1.06000 · Δ <script>'],
    ],
  }
  const approved = await call(page, 'finding_handoff', { record })
  const destination = path.join(dir, 'offline.html')
  await call(page, 'finding_handoff', { record, approved, destination })
  assert.equal(await readFile(destination, 'utf8'), approved)
  assert.ok(!approved.includes('<script>'))
  console.log(
    'Verified confirmed dependencies, three revisions, a retained conclusion, inbox, backup and inert HTML.',
  )
}
export async function checkInbox(page, dir) {
  await page
    .locator('.project-list .project')
    .filter({ hasText: folder(dir) })
    .click()
  await button(page, 'Review inbox').click()
  await page.getByText('2 open concerns', { exact: true }).waitFor()
  await page.getByText(/1 finding · 4 passages · 3 awaiting decisions/).waitFor()
  await button(page, 'Close dialog').click()
  console.log('Verified independent concerns and outstanding decisions after restart.')
}
