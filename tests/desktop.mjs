import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { testExperience } from './desktop-experience.mjs'
import { testUpdates } from './desktop-updates.mjs'
import { testWorkspace } from './desktop-workspace.mjs'
import {
  testConversation,
  reopenConversation,
  reopenNative,
  testBringWork,
  testNarrow,
  checkReturn,
  testFirstAsk,
  testOffline,
} from './desktop-conversation.mjs'
import { testInbox, checkInbox } from './desktop-inbox.mjs'
import { testBatch, checkBatchReopened } from './desktop-batch.mjs'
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

async function launch(binary = executable, providerPath = bin, data = registry, savedProfile) {
  const profile = savedProfile ?? (await mkdtemp(path.join(directory, 'webview-')))
  if (savedProfile) await rm(path.join(profile, 'EBWebView', 'DevToolsActivePort'), { force: true })
  // Even discovery must never run the developer's installed providers.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path'))
  app = spawn(binary, [], {
    windowsHide: true,
    stdio: 'inherit',
    env: {
      ...env,
      PATH: [
        providerPath,
        path.dirname(
          execFileSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)[0],
        ),
      ].join(path.delimiter),
      R3LEMMA_DATA: data,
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

async function quit(close) {
  // Exercise the same native close request as the window's X button.
  if (close) close()
  else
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
  await testProject(page, directory, process.argv.includes('--project-only'))
  await quit()
  if (process.argv.includes('--project-only')) return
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
  const batchOnly = process.argv.includes('--batch-only')
  const conversationOnly = process.argv.includes('--conversation-only')
  const upgradeOnly = process.argv.includes('--upgrade-only')
  const bringOnly = process.argv.includes('--bring-only')
  const narrowOnly = process.argv.includes('--narrow-only')
  const startOnly = process.argv.includes('--start-only')
  const workspaceOnly = process.argv.includes('--workspace-only')
  const updatesOnly = process.argv.includes('--updates-only')
  const experienceOnly =
    process.argv.includes('--experience-only') || process.argv.includes('--interactions-only')
  const projectOnly = process.argv.includes('--project-only') || process.argv.includes('--research-only')
  const full =
    !projectOnly &&
    !batchOnly &&
    !workspaceOnly &&
    !updatesOnly &&
    !experienceOnly &&
    !startOnly &&
    !narrowOnly &&
    !bringOnly &&
    !upgradeOnly &&
    !conversationOnly &&
    !inboxOnly &&
    !providersOnly &&
    !draftOnly &&
    !catalogOnly &&
    !delegationOnly
  if (full || updatesOnly) {
    await launch(executable, bin, path.join(directory, 'update-registry'))
    await testUpdates(page, app.pid)
    await quit()
  }
  if (batchOnly) {
    await launch()
    await testBatch(page, directory, await pilot())
    await quit()
    await launch()
    await choose(path.join(directory, 'batch'))
    await checkBatchReopened(page)
    await quit()
  }
  if (full || workspaceOnly) {
    let data, profile
    const fixtures = path.join(directory, 'workspace-providers')
    await mkdir(fixtures)
    for (const file of ['claude.exe', 'codex.exe'])
      await copyFile(path.join(bin, file), path.join(fixtures, file))
    await testWorkspace(async (fresh = false, withoutProviders = false) => {
      if (fresh || !data) {
        data = await mkdtemp(path.join(directory, 'workspace-'))
        profile = await mkdtemp(path.join(directory, 'workspace-profile-'))
      }
      await launch(executable, withoutProviders ? data : fixtures, data, profile)
      return { page, pid: app.pid, data, bin: fixtures }
    }, quit)
  }
  if (narrowOnly) {
    await launch()
    await testNarrow(page, bin)
    await quit()
  }
  if (bringOnly) {
    await launch()
    await field('Your question').fill('Review the imported material')
    await button('Use Codex CLI').click()
    await button('Save locally').click()
    await page.locator('.turn').waitFor()
    const [p] = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_projects'))
    await testBringWork(page, p, bin, 0)
    await quit()
  }
  if (upgradeOnly) {
    const old = process.env.R3LEMMA_V020_EXE
    assert.ok(old, 'Set R3LEMMA_V020_EXE to the packaged v0.2.0 executable.')
    await launch(old)
    const invoke = (op, args) =>
      page.evaluate(([op, args]) => window.__TAURI_INTERNALS__.invoke(op, args), [op, args])
    const source = path.join(directory, 'old-pilot.json')
    const folder = path.join(directory, 'legacy')
    const backup = path.join(directory, 'legacy-backup')
    const restored = path.join(directory, 'legacy-restored')
    const exported = path.join(directory, 'legacy-export.json')
    const imported = path.join(directory, 'legacy-import')
    for (const dir of [folder, backup, restored, imported]) await mkdir(dir)
    await writeFile(source, JSON.stringify(await pilot()))
    const [preview] = await invoke('preview_import', { source })
    const { id, revision, document } = await invoke('import_project', {
      source,
      selection: preview.digest,
      folder,
    })
    await invoke('set_role', { id, role: 'investigation', choice: 'Simulation' })
    // Generate a genuine v0.2.0 work record with the old built-in simulation.
    const scope = { kind: 'rework', itemId: document.items[0].id }
    const draft = await invoke('work_preview', { id, revision, scope })
    assert.equal(draft.settings.model, 'Sim Editor')
    const approved = await invoke('work_preview', {
      id,
      revision,
      scope,
      settings: draft.settings,
      saveDigest: draft.digest,
    })
    const run = await invoke('start_simulation', { id, scope, digest: approved.digest })
    const progress = await invoke('advance_simulation', { id, runId: run.id, attempt: 1 })
    assert.equal(progress.run.state, 'Completed')
    const original = await invoke('open_project', { id })
    const oldRuns = await invoke('run_history', { id })
    await invoke('export_project', { id, destination: exported })
    await invoke('backup_project', { id, folder: backup })
    await quit()
    const db = path.join(folder, 'project.sqlite3')
    const bytes = await readFile(db)
    await launch()
    await choose(folder)
    await page.locator('.tree-map').waitFor()
    const read = await invoke('open_project', { id })
    assert.equal(read.journal.turns.length, 0)
    assert.deepEqual(read.document, original.document)
    const history = await invoke('run_history', { id })
    assert.equal(history[0].id, oldRuns[0].id)
    assert.deepEqual(history[0].attempts, oldRuns[0].attempts)
    assert.equal((await invoke('role_defaults', { id })).project.investigation, 'Simulation')
    assert.deepEqual(await readFile(db), bytes)
    await button('Edit question').click()
    await field('Research question').fill('Can we control the time step?')
    await button('Save changes').click()
    await page.getByRole('heading', { name: 'Can we control the time step?', exact: true }).waitFor()
    const edited = await invoke('open_project', { id })
    assert.ok(edited.revision > read.revision)
    await button('Conversation').click()
    await field('Your question').fill('Ask about the existing evidence')
    await button('Save locally').click()
    await page.locator('.turn').getByText('Ask about the existing evidence').waitFor()
    assert.deepEqual((await invoke('open_project', { id })).document, edited.document)
    const copy = await invoke('restore_project', { source: backup, folder: restored })
    assert.notEqual(copy.id, id)
    assert.deepEqual({ ...copy.document, id }, original.document)
    assert.equal(copy.journal.turns.length, 0)
    assert.deepEqual((await invoke('run_history', { id: copy.id }))[0].attempts, history[0].attempts)
    const [oldExport] = await invoke('preview_import', { source: exported })
    const reimport = await invoke('import_project', {
      source: exported,
      selection: oldExport.digest,
      folder: imported,
    })
    assert.equal(reimport.journal.turns.length, 0)
    assert.deepEqual(reimport.document.links, original.document.links)
    assert.deepEqual(
      reimport.document.items.flatMap((i) => i.tasks),
      original.document.items.flatMap((i) => i.tasks),
    )
    assert.deepEqual(await invoke('run_history', { id: reimport.id }), [])
    await quit()
    console.log(
      'Passed real v0.2.0 project, work history, backup, export, read-only opening, role and manual editing.',
    )
  }
  if (full || projectOnly) await workspace()
  if (full || conversationOnly || startOnly) {
    await launch()
    await testFirstAsk(page, bin)
    await quit()
    await launch(executable, directory)
    await testOffline(page)
    await quit()
  }
  if (full || conversationOnly) {
    await launch()
    const saved = await testConversation(page, directory, bin)
    await quit()
    await launch()
    const native = await reopenConversation(page, saved, directory, bin)
    await quit()
    await launch()
    await reopenNative(page, native, bin)
    await quit()
    await launch()
    await checkReturn(page, native)
    await testNarrow(page, bin)
    await quit()
  }
  if (full || inboxOnly) {
    const inboxProfile = await mkdtemp(path.join(directory, 'inbox-profile-'))
    await launch(executable, bin, registry, inboxProfile)
    await testInbox(page, directory, await pilot())
    await quit()
    await launch(executable, bin, registry, inboxProfile)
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
  if (full || experienceOnly) {
    const data = path.join(directory, 'desktop-experience')
    const profile = path.join(directory, 'layout-profile')
    await mkdir(data)
    await testExperience(
      async () => {
        await launch(executable, directory, data, profile)
        return { page, pid: app.pid }
      },
      quit,
      data,
    )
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
