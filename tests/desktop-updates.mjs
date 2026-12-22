import assert from 'node:assert/strict'
import { native } from './desktop-experience.mjs'
import { box, button } from './workspace/controls.mjs'

// Keep the real WebView, menus and progress channel. Only the three update
// commands get local responses. No installer is downloaded or started.
function mockUpdates() {
  const fetch = window.fetch
  const response = (value, status = 'ok') =>
    Response.json(value, { headers: { 'Tauri-Response': status } })
  const updates = (window.testUpdates = { result: 'available', checks: 0, downloads: [], installs: [] })
  window.fetch = async (url, options) => {
    const command = String(url).split('/').at(-1)
    if (command === 'check_app_update') {
      updates.checks++
      if (updates.result === 'error') return response('Offline during check', 'error')
      return response({
        current: '0.4.0',
        available: updates.result === 'available' ? { version: '0.5.0', notes: 'Improved project search.' } : null,
        unavailable: null,
      })
    }
    if (command === 'download_app_update') {
      const { version, progress } = JSON.parse(options.body)
      updates.downloads.push(version)
      const channel = Number(progress.split(':')[1])
      if (updates.rejectDownload) {
        window.__TAURI_INTERNALS__.runCallback(channel, { index: 0, end: true })
        return response('The update signature could not be verified.', 'error')
      }
      window.__TAURI_INTERNALS__.runCallback(channel, { index: 0, message: 37 })
      await new Promise((resolve) => (updates.finishDownload = resolve))
      window.__TAURI_INTERNALS__.runCallback(channel, { index: 1, end: true })
      return response(null)
    }
    if (command === 'install_app_update') {
      updates.installs.push(JSON.parse(options.body).version)
      await new Promise((resolve) => (updates.finishInstall = resolve))
      return response('Install failed on this device', 'error')
    }
    return fetch(url, options)
  }
}

export async function testUpdates(page, pid) {
  const bar = native(pid, 'bar').items
  const help = bar.findIndex((entry) => entry.title === 'Help')
  const check = bar[help].children.findIndex((entry) => entry.title.startsWith('Check for updates'))
  assert.ok(check >= 0 && bar[help].children[check].enabled)
  const open = () => native(pid, 'command', help, check)
  const dialog = page.getByRole('dialog', { name: 'App updates' })
  const notice = page.locator('.workspace-status .update-notice')
  const automatic = dialog.getByRole('checkbox', { name: /Check automatically/ })
  const update = button(dialog, 'Update and restart')
  const again = button(dialog, 'Check again')
  const question = box(page)
  const calls = () =>
    page.evaluate(() => {
      const { checks, downloads, installs } = window.testUpdates
      return { checks, downloads, installs }
    })

  // The unbundled executable must refuse updates even on a connected machine.
  open()
  await dialog.filter({ hasText: /signed|portable/i }).waitFor()
  assert.equal(await update.count(), 0)
  await page.keyboard.press('Escape')
  await page.addInitScript(mockUpdates)
  await page.reload()
  await notice.waitFor()
  assert.equal(await notice.innerText(), 'Update available')
  await page.screenshot({ path: '.ui-test/desktop-update-notice.png' })
  assert.equal(await dialog.count(), 0)
  assert.deepEqual(await calls(), { checks: 1, downloads: [], installs: [] })

  await question.fill('Keep this question')
  await notice.click()
  await dialog.filter({ hasText: /draft/i }).waitFor()
  assert.match(await dialog.innerText(), /0\.5\.0/)
  assert.equal(await dialog.locator('button:enabled').filter({ hasText: 'Update and restart' }).count(), 0)
  await button(dialog, 'Later').click()
  assert.equal(await question.inputValue(), 'Keep this question')
  await question.fill('')
  await notice.click()
  await page.screenshot({ path: '.ui-test/desktop-update.png', animations: 'disabled' })
  await page.evaluate(() => (window.testUpdates.rejectDownload = true))
  await update.click()
  await dialog.filter({ hasText: 'signature could not be verified' }).waitFor()
  assert.deepEqual((await calls()).installs, [])
  await page.evaluate(() => (window.testUpdates.rejectDownload = false))
  await update.click()
  await dialog.locator('progress[value="37"]').or(dialog.getByText('37%', { exact: false })).first().waitFor()
  await button(dialog, 'Keep working').click()
  await question.fill('Typing while the download finishes')
  await notice.click()
  await dialog.getByRole('progressbar').waitFor()
  await page.evaluate(() => window.testUpdates.finishDownload())
  await notice.filter({ hasText: 'Restart to update' }).waitFor()
  await dialog.filter({ hasText: /draft/i }).waitFor()
  assert.deepEqual(await calls(), { checks: 1, downloads: ['0.5.0', '0.5.0'], installs: [] })
  await page.keyboard.press('Escape')
  assert.equal(await question.inputValue(), 'Typing while the download finishes')
  await question.fill('')
  await notice.click()
  await button(dialog, 'Restart to update').click()
  await page.waitForFunction(() => window.testUpdates.installs.length > 0)
  native(pid, 'systemClose')
  await page.keyboard.press('Escape')
  assert.ok(await dialog.isVisible())
  await page.evaluate(() => window.testUpdates.finishInstall())
  await dialog.filter({ hasText: 'Install failed on this device' }).waitFor()
  assert.deepEqual(await calls(), { checks: 1, downloads: ['0.5.0', '0.5.0'], installs: ['0.5.0'] })

  await automatic.uncheck()
  await page.reload()
  await question.waitFor()
  assert.equal((await calls()).checks, 0)
  await page.evaluate(() => (window.testUpdates.result = 'current'))
  open()
  await dialog.filter({ hasText: /up to date/i }).waitFor()
  assert.equal(await automatic.isChecked(), false)
  await page.evaluate(() => (window.testUpdates.result = 'error'))
  await again.click()
  await dialog.filter({ hasText: 'Offline during check' }).waitFor()
  await page.evaluate(() => (window.testUpdates.result = 'available'))
  await again.click()
  await button(dialog, 'Later').click()
  open()
  await dialog.filter({ hasText: 'Improved project search.' }).waitFor()
  await update.click()
  await page.waitForFunction(() => !!window.testUpdates.finishDownload)
  await page.evaluate(() => window.testUpdates.finishDownload())
  await page.waitForFunction(() => !!window.testUpdates.finishInstall)
  assert.deepEqual(await calls(), { checks: 4, downloads: ['0.5.0'], installs: ['0.5.0'] })
  await page.evaluate(() => window.testUpdates.finishInstall())
  await dialog.filter({ hasText: 'Install failed on this device' }).waitFor()
  await page.keyboard.press('Escape')
  console.log('Passed app update notices, manual checks, draft protection, deferral, restart and failure recovery.')
}
