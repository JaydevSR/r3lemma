import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

// Files live under the test directory. The pilot was imported to <directory>/pilot.
const table = ['managed', 'versions', 'table.csv']
const first = 'L,Q\n10,1.10000\n80,1.01250\n'
const second = 'L,Q\n10,1.10000\n80,1.01300\n'
// Running this file would leave a marker. The workflow must only hash it.
const code =
  "import pathlib\npathlib.Path(__file__).with_name('executed.txt').write_text('ran')\nprint(round(1.0125 - 1.1, 5))\n"
const wording = 'The controlled comparison rejects both single-variable explanations.'
const other = 'Endpoint check'
const short = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12)
const files = (directory) => ({
  table: path.join(directory, 'pilot', ...table),
  repo: path.join(directory, 'versions-code'),
  code: path.join(directory, 'versions-code', 'delta.py'),
})
const git = (repo, ...args) =>
  execFileSync(
    'git',
    [
      '-C',
      repo,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'core.autocrlf=false',
    ].concat(['-c', 'commit.gpgsign=false'], args),
    { encoding: 'utf8' },
  ).trim()

function controls(page) {
  const inspector = page.locator('.ins-modal')
  const button = (name, scope = inspector) => scope.getByRole('button', { name, exact: true })
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const row = (name) => inspector.getByRole('article', { name, exact: true })
  const expect = (name, state) => row(name).locator('.iv-state').filter({ hasText: state }).waitFor()
  async function open(id) {
    await button('Fit graph', page).click()
    await page.locator(`.kg-point[data-id="${id}"]`).click()
    await inspector.waitFor()
  }
  async function close() {
    await button('Close node').click()
    await inspector.waitFor({ state: 'hidden' })
  }
  async function record(file) {
    await inspector.getByRole('textbox', { name: 'File to record', exact: true }).fill(file)
    await button('Record version').click()
    await saved()
  }
  async function use(digest, input) {
    await button(`Use version ${digest} of ${input}`).click()
    await saved()
  }
  return { inspector, button, saved, row, expect, open, close, record, use }
}

export async function testVersions(page, directory) {
  const { inspector, button, saved, row, expect, open, close, record, use } = controls(page)
  const { table: data, repo, code: script } = files(directory)
  await mkdir(path.dirname(data), { recursive: true })
  await mkdir(repo)
  await writeFile(data, first)
  await writeFile(script, code)
  git(repo, 'init', '-q')
  git(repo, 'add', 'delta.py')
  git(repo, 'commit', '-qm', 'Difference calculation')
  const head = git(repo, 'rev-parse', 'HEAD')

  await button('Knowledge graph', page).click()
  await open('dataset')
  await inspector.getByText('Text description only · unverified', { exact: false }).waitFor()
  await record(table.join('/'))
  await expect('Version ' + short(first), 'Matches current file')
  await row('Version ' + short(first))
    .getByText('No verified Git revision')
    .waitFor()
  await close()

  await open('delta')
  await record(script)
  await expect('Version ' + short(code), 'Matches current file')
  await row('Version ' + short(code))
    .getByText('Git ' + head.slice(0, 10))
    .waitFor()
  await close()

  // A linked text description is never presented as a verified file.
  await open('finding')
  await expect('Input Simulation table', 'Unverified')
  await row('Input Simulation table').getByText('A text description is not a verified file').waitFor()
  await use(short(first), 'Simulation table')
  await use(short(code), 'Difference calculation')
  await expect('Input Simulation table', 'Matches current file')
  await expect('Input Difference calculation', 'Matches current file')
  await close()

  // A second finding keeps its own explicit choice.
  await button('Add item', page).click()
  const modal = page.locator('dialog[open]')
  await modal.locator('input[name=title]').fill(other)
  await modal.getByLabel('Item type').selectOption('Result')
  await button('Create item', modal).click()
  await saved()
  await button('Connections').click()
  await button('Link item').click()
  await modal.locator('[name=to]').selectOption('dataset')
  await modal.locator('[name=relation]').selectOption('Supported by')
  await button('Add link', modal).click()
  await saved()
  await button('Overview').click()
  await use(short(first), 'Simulation table')
  await close()

  // Editing the file flags both findings. A newer version is not adopted until chosen.
  await writeFile(data, second)
  await open('dataset')
  await expect('Version ' + short(first), 'Changed since recorded')
  await record(table.join('/'))
  await expect('Version ' + short(second), 'Matches current file')
  await expect('Version ' + short(first), 'Changed since recorded')
  await close()
  await open('finding')
  await expect('Input Simulation table', 'Changed since recorded')
  await inspector.locator('.iv-flag').filter({ hasText: '1 needs review' }).waitFor()
  const changed = row('Input Simulation table')
  await changed.getByText('Compare file identifiers').click()
  assert.deepEqual(
    await changed.locator('.iv-hash code').allTextContents(),
    [first, second].map((s) => createHash('sha256').update(s).digest('hex')),
  )
  assert.match(await changed.innerText(), /Historical file contents are unavailable/)
  await changed.getByText('Compare file identifiers').click()
  await inspector.locator('.ins-block').getByText(wording, { exact: false }).waitFor()
  await use(short(second), 'Simulation table')
  await expect('Input Simulation table', 'Matches current file')
  await button('History').click()
  await inspector
    .getByRole('region', { name: 'History', exact: true })
    .locator('.ins-entry')
    .getByText('Previously managed/versions/table.csv · SHA-256 ' + short(first), { exact: false })
    .waitFor()
  await button('Overview').click()
  await close()

  // Restoring identical bytes clears the first finding's mismatch.
  await writeFile(data, first)
  await button(`Result · ${other}`, page.locator('.kg-viewport')).click()
  await expect('Input Simulation table', 'Matches current file')
  await close()

  // Removing the code file flags the finding without changing its record.
  await rm(script)
  await open('finding')
  await expect('Input Simulation table', 'Changed since recorded')
  await expect('Input Difference calculation', 'File unavailable')
  await row('Input Difference calculation').getByText(short(code), { exact: true }).waitFor()
  await inspector.locator('.iv-flag').filter({ hasText: '2 need review' }).waitFor()
  await inspector.locator('.ins-block').getByText(wording, { exact: false }).waitFor()
  await inspector.locator('.iv-flag').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '.ui-test/desktop-versions.png' })
  await close()
  assert.equal(existsSync(path.join(repo, 'executed.txt')), false)
  await button('Project tree', page).click()
}

export async function checkVersionsReopened(page, directory) {
  const { inspector, button, row, expect, open, close } = controls(page)
  const { repo, code: script } = files(directory)
  await button('Knowledge graph', page).click()
  await open('finding')
  await expect('Input Simulation table', 'Changed since recorded')
  await row('Input Simulation table').getByText(short(second), { exact: true }).waitFor()
  await expect('Input Difference calculation', 'File unavailable')
  await row('Input Difference calculation').getByText(short(code), { exact: true }).waitFor()
  await inspector.locator('.ins-block').getByText(wording, { exact: false }).waitFor()
  await button('History').click()
  await inspector
    .getByRole('region', { name: 'History', exact: true })
    .locator('.ins-entry')
    .getByText('Previously managed/versions/table.csv · SHA-256 ' + short(first), { exact: false })
    .waitFor()
  await button('Overview').click()

  // External approval survives a restart. Restoring the file clears its warning.
  await writeFile(script, code)
  await button('Check files').click()
  await expect('Input Difference calculation', 'Matches current file')
  await row('Input Difference calculation')
    .getByText(/Recorded bytes restored/)
    .waitFor()
  await row('Input Difference calculation')
    .getByText('Git ' + git(repo, 'rev-parse', 'HEAD').slice(0, 10))
    .waitFor()
  const tableRow = row('Input Simulation table')
  await tableRow.getByText('Earlier versions').click()
  await tableRow
    .locator('button')
    .filter({ hasText: short(first) })
    .click()
  await expect('Input Simulation table', 'Matches current file')
  await button(`Use version ${short(second)} of Simulation table`).click()
  await expect('Input Simulation table', 'Changed since recorded')
  await close()

  await button(`Result · ${other}`, page.locator('.kg-viewport')).click()
  await expect('Input Simulation table', 'Matches current file')
  await row('Input Simulation table').getByText(short(first), { exact: true }).waitFor()
  await close()
  await open('dataset')
  await expect('Version ' + short(second), 'Changed since recorded')
  await expect('Version ' + short(first), 'Matches current file')
  await row('Version ' + short(first))
    .getByText(other, { exact: false })
    .waitFor()
  await close()
  assert.equal(existsSync(path.join(repo, 'executed.txt')), false)
  await button('Project tree', page).click()
}
