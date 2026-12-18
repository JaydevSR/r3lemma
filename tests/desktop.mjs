import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { testInbox, checkInbox } from './desktop-inbox.mjs'
import { pilot, testProject, checkProjectReopened } from './desktop-project.mjs'
import { testRecovery, checkRecoveryReopened } from './desktop-recovery.mjs'
import { testProviders, checkProvidersReopened } from './desktop-providers.mjs'
import { testDraft, checkDraftReopened } from './desktop-draft.mjs'
import { testDelegation, checkDelegationReopened } from './desktop-delegation.mjs'
import { testCatalog, checkCatalogReopened, checkUnavailableProviders } from './desktop-catalog.mjs'

// Drive the packaged React UI inside WebView2, with no Node server or real projects.
const executable = path.resolve(process.env.R3LEMMA_EXE || 'src-tauri/target/release/r3lemma.exe')
await stat(executable)
const directory = await mkdtemp(path.join(tmpdir(), 'r3lemma-ui-'))
const registry = path.join(directory, 'registry')
const bin = path.join(directory, 'providers')
const first = path.join(directory, 'A — Δ')
const second = path.join(directory, 'B')
const moved = path.join(directory, 'Moved')
const title = 'Finite-size effects'
const errors = []
let app, browser, page

async function launch() {
  const profile = await mkdtemp(path.join(directory, 'webview-'))
  // Even discovery must never run the developer's installed providers.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path'))
  app = spawn(executable, [], {
    windowsHide: true,
    stdio: 'inherit',
    env: {
      ...env,
      PATH: [
        bin,
        path.dirname(
          execFileSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)[0],
        ),
      ].join(path.delimiter),
      R3LEMMA_DATA: registry,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0',
    },
  })
  await once(app, 'spawn')
  // Read only the ephemeral debugging port allocated to this test's fresh profile.
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    assert.equal(app.exitCode, null, 'The desktop app exited during startup')
    const portFile = await readFile(path.join(profile, 'EBWebView', 'DevToolsActivePort'), 'utf8')
      .catch(() => readFile(path.join(profile, 'DevToolsActivePort'), 'utf8'))
      .catch(() => '')
    const port = Number(portFile.split('\n')[0])
    if (port) {
      browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
      break
    }
    await delay(100)
  }
  assert.ok(browser, 'WebView2 did not publish its debugging port')
  const context = browser.contexts()[0]
  page = context.pages()[0] || (await context.waitForEvent('page'))
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.locator('.desktop').waitFor()
  assert.equal(new URL(page.url()).hostname, 'tauri.localhost')
  await page.locator('.sidebar .side-action:enabled').first().waitFor()
}

async function quit() {
  // Exercise the same native close request as the window's X button.
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `if (!(Get-Process -Id ${app.pid}).CloseMainWindow()) { exit 1 }`,
    ],
    { windowsHide: true },
  )
  const [code] = await once(app, 'exit', { signal: AbortSignal.timeout(15000) })
  assert.equal(code, 0)
  await browser.close()
  browser = undefined
}

const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByRole('textbox', { name, exact: true })
const projects = () => page.locator('.project-list .project')
const choose = (folder) => projects().filter({ hasText: folder }).click()
const alert = () => page.getByRole('alert')
async function checkTree(question, count) {
  await page.getByRole('heading', { name: question, exact: true }).waitFor()
  assert.equal(await projects().count(), count)
  assert.equal(await page.locator('.tree-node').count(), 1)
  assert.equal(await page.locator('.tree-root .node-main strong').textContent(), title)
  assert.equal(await projects().filter({ hasText: title }).count(), count)
  await page.getByText('Saved locally', { exact: true }).waitFor()
}

async function create(folder, question) {
  await button('New project').click()
  await field('Project name').fill(title)
  await field('Research question').fill(question)
  await field('Project folder').fill(folder)
  await button('Create project').click()
}

async function workspace() {
  await mkdir(first)
  await mkdir(second)
  await mkdir('.ui-test', { recursive: true })
  await launch()
  assert.equal(await projects().count(), 0)
  await create(first, 'Does size matter?')
  await checkTree('Does size matter?', 1)
  await button('Edit question').click()
  const question = field('Research question')
  await question.fill('How does size affect the time step?')
  await page.keyboard.press('Escape')
  await button('Keep editing').click()
  assert.equal(await question.inputValue(), 'How does size affect the time step?')
  const database = path.join(first, 'project.sqlite3')
  await chmod(database, 0o444)
  try {
    await button('Save changes').click()
    await alert().waitFor()
    assert.equal(await question.inputValue(), 'How does size affect the time step?')
  } finally {
    await chmod(database, 0o666)
  }
  await button('Save changes').click()
  await checkTree('How does size affect the time step?', 1)
  await page.screenshot({ path: '.ui-test/desktop-tree.png' })
  await create(first, 'What else changed?')
  await alert().waitFor()
  assert.equal(await projects().count(), 1)
  assert.equal(await field('Research question').inputValue(), 'What else changed?')
  await field('Project folder').fill(second)
  await button('Create project').click()
  await checkTree('What else changed?', 2)
  await quit()

  await launch()
  await choose(first)
  await checkTree('How does size affect the time step?', 2)
  await button('Edit question').click()
  await field('Research question').fill('Can we vary size independently?')
  // Simulate another editor committing through the same revision-checked Rust command.
  await page.evaluate(async (folder) => {
    const { invoke } = window.__TAURI_INTERNALS__
    const { id } = (await invoke('list_projects')).find((p) => p.folder === folder)
    const { revision } = await invoke('open_project', { id })
    await invoke('save_question', { id, revision, question: 'What did the comparison show?' })
  }, first)
  await button('Save changes').click()
  await alert().filter({ hasText: 'changed' }).waitFor()
  await button('Review latest').click()
  await page.locator('.ws-quote').filter({ hasText: 'What did the comparison show?' }).waitFor()
  assert.equal(await field('Research question').inputValue(), 'Can we vary size independently?')
  await page.screenshot({ path: '.ui-test/desktop-conflict.png' })
  await button('Save changes').click()
  await checkTree('Can we vary size independently?', 2)
  await choose(second)
  await checkTree('What else changed?', 2)
  await rename(first, moved)
  await choose(first)
  await alert().waitFor()
  await field('Project folder').fill(second)
  await button('Locate project').click()
  await alert().filter({ hasText: 'different project' }).waitFor()
  await field('Project folder').fill(moved)
  await button('Locate project').click()
  await checkTree('Can we vary size independently?', 2)
  await assert.rejects(stat(first), { code: 'ENOENT' })
  await quit()

  await launch()
  await choose(moved)
  await checkTree('Can we vary size independently?', 2)
  await choose(second)
  await checkTree('What else changed?', 2)
  // The folder can also disappear while an editor is still open.
  await button('Edit question').click()
  await field('Research question').fill('Can we control the time step?')
  await rename(second, first)
  await button('Save changes').click()
  await alert().waitFor()
  await button('Locate project').click()
  await field('Project folder').fill(first)
  await button('Use folder').click()
  await page.locator('.ws-quote').filter({ hasText: 'What else changed?' }).waitFor()
  assert.equal(await field('Research question').inputValue(), 'Can we control the time step?')
  await button('Save changes').click()
  await checkTree('Can we control the time step?', 2)
  await choose(moved)
  await checkTree('Can we vary size independently?', 2)
  await quit()
  console.log('Passed desktop creation, read-only retry, restart, stale drafts, isolation and relocation.')
  await launch()
  await testProject(page, directory)
  await quit()
  await launch()
  await checkProjectReopened(page, directory)
  const interrupted = await testRecovery(page, directory)
  // Bypass the window close handler to test recovery after a real process loss.
  const terminated = once(app, 'exit', { signal: AbortSignal.timeout(15000) })
  assert.ok(app.kill('SIGKILL'))
  await terminated
  await browser.close()
  browser = undefined
  await launch()
  await checkRecoveryReopened(page, interrupted)
  await quit()
}

try {
  await mkdir('.ui-test', { recursive: true })
  await mkdir(bin)
  execFileSync(
    'rustc',
    ['--edition', '2021', 'src-tauri/src/providers/cli/fixture.rs', '-o', path.join(bin, 'codex.exe')],
    { windowsHide: true },
  )
  await copyFile(path.join(bin, 'codex.exe'), path.join(bin, 'claude.exe'))
  const providersOnly = process.argv.includes('--providers-only')
  const draftOnly = process.argv.includes('--draft-only')
  const catalogOnly = process.argv.includes('--catalog-only')
  const delegationOnly = process.argv.includes('--delegation-only')
  const inboxOnly = process.argv.includes('--inbox-only')
  const full = !inboxOnly && !providersOnly && !draftOnly && !catalogOnly && !delegationOnly
  if (full) await workspace()
  if (full || inboxOnly) {
    await launch()
    await testInbox(page, directory, await pilot())
    await quit()
    await launch()
    await checkInbox(page, directory)
    await quit()
  }
  if (full || providersOnly || draftOnly) {
    await launch()
    if (!draftOnly) await testProviders(page, directory, bin)
    if (!providersOnly) await testDraft(page, directory)
    await quit()
    await launch()
    if (!draftOnly) await checkProvidersReopened(page, directory, bin)
    if (!providersOnly) await checkDraftReopened(page, directory)
    await quit()
  }
  if (full || delegationOnly) {
    await launch()
    await testDelegation(page, directory, bin)
    await quit()
    await launch()
    await checkDelegationReopened(page, directory, bin)
    await quit()
  }
  if (full || catalogOnly) {
    await launch()
    await testCatalog(page, directory, bin)
    await quit()
    await launch()
    await checkCatalogReopened(page, directory, bin)
    await quit()
    await rename(path.join(bin, 'claude.exe'), path.join(bin, 'unavailable.exe'))
    await writeFile(path.join(bin, 'unsupported'), '')
    await launch()
    await checkUnavailableProviders(page, bin)
    await quit()
  }
  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: '.ui-test/desktop-failure.png' }).catch(() => {})
    console.error(
      await page
        .locator('body')
        .innerText()
        .catch(() => ''),
      errors,
    )
  }
  throw error
} finally {
  if (app?.exitCode === null) app.kill()
  await browser?.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
