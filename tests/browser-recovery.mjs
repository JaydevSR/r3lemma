import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const button = (root, name) => root.getByRole('button', { name, exact: true })
async function exported(page, control) {
  const [file] = await Promise.all([page.waitForEvent('download'), control.click()])
  const content = JSON.parse(await readFile(await file.path(), 'utf8'))
  await file.delete()
  return content
}

async function fits(root, selector, target = 44) {
  const clipped = await root.evaluate(
    (el, { selector, target }) => {
      const issues = []
      const viewport = el.getBoundingClientRect()
      if (el.scrollWidth > el.clientWidth + 1)
        issues.push('horizontal overflow ' + (el.scrollWidth - el.clientWidth))
      for (const node of el.querySelectorAll(selector)) {
        if (!node.getClientRects().length || node.closest('[inert]')) continue
        const { x, right, width, height } = node.getBoundingClientRect()
        if (
          width < target - 0.1 ||
          height < target - 0.1 ||
          x < viewport.x - 1 ||
          right > viewport.right + 1 ||
          right > innerWidth + 1
        )
          issues.push([node.getAttribute('aria-label') || node.innerText || node.localName, x, width, height])
      }
      return issues
    },
    { selector, target },
  )
  assert.deepEqual(clipped, [])
}

// Exercise the browser's own revision protocol. Another browser tab has
// genuinely saved a newer revision in this isolated workspace.
export async function browserRecovery(page, capture, state) {
  const modal = page.locator('dialog[open]')
  const close = () => page.keyboard.press('Escape')
  const sidebar = page.locator('.sidebar')
  const latest = await state()
  const competitor = await page.context().newPage()
  try {
    await competitor.goto(page.url())
    await button(competitor, 'New project').click()
    await competitor.getByRole('textbox', { name: 'Project name' }).fill('Saved by a second editor')
    await button(competitor, 'Create project').click()
    await competitor.locator('.project[aria-current]').filter({ hasText: 'Saved by a second editor' }).waitFor()
    await competitor.getByText('Saved locally', { exact: true }).waitFor()
  } finally {
    await competitor.close()
  }
  assert.equal((await state()).length, latest.length + 1)
  await page.bringToFront()
  const device = await page.context().newCDPSession(page)
  await device.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  const size = (width) => page.setViewportSize({ width, height: width === 768 ? 640 : 844 })
  const menu = button(page, 'Show projects')
  for (const width of [320, 390, 768]) {
    await size(width)
    await fits(page.locator('.appbar'), 'button')
    assert.equal(await page.locator('.views button').count(), 3)
    await menu.press('Enter')
    await sidebar.locator('.project[aria-current]:focus').waitFor()
    assert.ok(await page.locator('.workspace').evaluate((el) => el.inert))
    await fits(sidebar, 'button')
    await capture('browser-drawer-' + width)
    await close()
    await page.locator('[aria-label="Show projects"]:focus').waitFor()
    await page.keyboard.press('Control+b')
    await sidebar.locator('.project[aria-current]:focus').waitFor()
    await button(sidebar, 'New project').press('Enter')
    await modal.locator('input[name=title]:focus').waitFor()
    await fits(modal.locator('.dialog-content'), 'input,textarea,button,select')
    if (width !== 768) await close()
  }
  await modal.locator('input[name=title]').fill('Local edits Δ')
  await button(modal, 'Create project').click()
  const warning = page.locator('.save-error')
  await warning.getByText(/Another tab saved changes/).waitFor()
  assert.equal(
    await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
    false,
  )
  for (const width of [768, 390, 320]) {
    await size(width)
    await fits(warning, 'button')
    await capture('browser-conflict-' + width)
  }
  const local = await exported(page, button(warning, 'Export'))
  assert.equal(local.title, 'Local edits Δ')
  assert.deepEqual(
    local.items.map((i) => i.kind),
    ['Section'],
  )
  await button(warning, 'Reload latest').click()
  const workspace = await exported(page, button(modal, 'Export workspace'))
  assert.deepEqual(workspace.projects, [...latest, local])
  await button(modal, 'Keep editing').press('Enter')
  assert.equal(await exported(page, button(warning, 'Export')).then((p) => p.id), local.id)
  await button(warning, 'Reload latest').click()
  await page.route('**/api/projects', (route) => route.abort(), { times: 1 })
  await button(modal, 'Discard edits and reload').click()
  await modal
    .getByRole('alert')
    .filter({ hasText: /Cannot reach the local server/ })
    .waitFor()
  await capture('browser-read-failed')
  assert.deepEqual(await exported(page, button(modal, 'Export workspace')), workspace)
  await button(modal, 'Discard edits and reload').click()
  const notice = page.locator('.browser-notice')
  await notice
    .getByRole('status')
    .filter({ hasText: /Loaded the latest/ })
    .waitFor()
  await fits(notice, 'button')
  await capture('browser-notice')
  const map = page.locator('.tree-map')
  await map.focus()
  await button(notice, 'Dismiss notification').press('Enter')
  await page.locator('.tree-map:focus').waitFor()
  assert.equal(await notice.count(), 0)
  await menu.click()
  await button(sidebar, 'Saved by a second editor').waitFor()
  assert.equal(await sidebar.locator('.project').filter({ hasText: local.title }).count(), 0)
  await button(sidebar, 'New project').click()
  await button(modal, 'Open a new finite-size example').press('Enter')
  await sidebar
    .locator('.project.is-active')
    .filter({ hasText: 'Finite-size effects · 2' })
    .waitFor({ state: 'attached' })
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor({ state: 'attached' })
  const saved = await state()
  assert.deepEqual(
    saved.slice(0, -1).map((p) => p.title),
    [...latest.map((p) => p.title), 'Saved by a second editor'],
  )
  const copy = saved.at(-1)
  assert.equal(copy.title, 'Finite-size effects · 2')
  assert.notEqual(copy.id, latest[0].id)
  assert.ok(copy.items.length > 10)
  await page.locator('.batch').click()
  await modal.getByText(/No tasks marked/).waitFor()
  await fits(modal.locator('.dialog-content'), 'button')
  await close()

  await page.keyboard.press('Control+k')
  const query = modal.getByRole('textbox', { name: 'Find in project', exact: true })
  await query.fill('Sources of variation')
  await query.press('Enter')
  const inspector = page.locator('.ins-modal')
  await button(inspector, 'Verify the two differences').press('Enter')
  await button(inspector, 'Mark for next batch').press('Enter')
  await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor({ state: 'attached' })
  await close()
  await close()
  await page.locator('.batch').click()
  const provider = modal.getByRole('combobox', { name: 'Worker 1 provider', exact: true })
  await provider.selectOption('claude')
  await button(modal, 'Add model').click()
  await modal.getByLabel('Worker 2 model').fill('Long-model-id-'.repeat(10))
  await modal.getByText('Review the context being sent').click()
  await modal.locator('textarea').fill('Do not launch. Review layout only.')
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  for (const width of [320, 390, 768, 1280]) {
    await size(width)
    const sheet = modal.locator('.browser-form')
    await fits(sheet, 'button,select,input,textarea,summary')
    // Enter the editor by Tab. Its full text area must clear the fixed action row.
    await modal.getByRole('spinbutton').press('Tab')
    const instructions = modal.locator('textarea:focus')
    await instructions.waitFor()
    const area = await modal.locator('.browser-fields').boundingBox()
    const edit = await instructions.boundingBox()
    assert.ok(
      edit.y >= area.y && edit.y + edit.height <= area.y + area.height + 1,
      JSON.stringify({ width, area, edit }),
    )
    await provider.focus()
    await provider.scrollIntoViewIfNeeded()
    assert.equal(await provider.inputValue(), 'claude')
    await capture('browser-batch-' + width)
    assert.equal(await modal.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    if (width === 320) await page.emulateMedia({ forcedColors: null, reducedMotion: 'reduce' })
  }
  await button(modal, 'Remove worker 2').press('Enter')
  assert.ok(await provider.evaluate((el) => document.activeElement === el))
  await close()
  await page.emulateMedia({ forcedColors: null, reducedMotion: null })
  await device.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await device.detach()
  await page.route('**/api/job', (route) => route.abort(), { times: 1 })
  await page.reload()
  const connection = button(page, 'Check connection')
  await connection.waitFor()
  await connection.click()
  await connection.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+b')
  await menu.waitFor()
  await page.keyboard.press('Control+b')
  await sidebar.locator('.project[aria-current]').waitFor()
  await page.keyboard.press('?')
  await modal.getByText('Open selected item').waitFor()
  await close()
  for (const [index, view] of ['Project tree', 'Knowledge graph', 'References'].entries()) {
    await page.keyboard.press(String(index + 1))
    await page.locator('.views [aria-current]').filter({ hasText: view }).waitFor()
  }
  assert.ok(!(await page.locator('body').innerText()).includes('Provider settings'))
  assert.equal(await page.evaluate(() => typeof window.__TAURI_INTERNALS__), 'undefined')
  console.log(
    'Passed real conflicting revision, project and workspace downloads, failed reload, safe recovery, offline reconnect, isolated example, toast keyboard return and coarse controls at 320, 390, 768 and desktop.',
  )
}
