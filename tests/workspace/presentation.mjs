import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { native } from '../desktop-experience.mjs'
import { button, field, focused, history, invoke, table } from './controls.mjs'
import { openPilot } from './maps.mjs'

// Start in the same click event as the user action, ahead of the first frame.
// Inspect every animation frame, including the native revision check, a resize,
// and a change to the project while only the chosen text should be on screen.
export async function watchPresentation(trigger) {
  await trigger.evaluate((el) => {
    el.addEventListener(
      'click',
      () => {
        const record = (window.projection = { frames: 0, failed: [], active: true })
        const sample = () => {
          if (!record.active) return
          const dialog = document.querySelector('.presentation[open]')
          const root = document.querySelector('#root')
          const corners = [
            [0, 0],
            [innerWidth - 1, 0],
            [0, innerHeight - 1],
            [innerWidth - 1, innerHeight - 1],
            [innerWidth / 2, innerHeight / 2],
          ]
          const safe =
            dialog &&
            root.inert &&
            root.getAttribute('aria-hidden') === 'true' &&
            getComputedStyle(root).visibility === 'hidden' &&
            getComputedStyle(dialog).opacity === '1' &&
            getComputedStyle(dialog, '::backdrop').opacity === '1' &&
            !dialog.getAnimations({ subtree: true }).length &&
            dialog.contains(document.activeElement) &&
            !/PRIVATE_|Provider settings/.test(document.body.innerText) &&
            corners.every(([x, y]) => dialog.contains(document.elementFromPoint(x, y)))
          if (!safe) record.failed.push([record.frames, document.activeElement?.tagName])
          record.frames++
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      },
      { once: true, capture: true },
    )
  })
}

export async function finishPresentation(page) {
  const { frames, failed } = await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    window.projection.active = false
    return window.projection
  })
  assert.ok(frames >= 2)
  assert.deepEqual(failed, [])
  return frames
}

const readDocument = (scope) => scope.locator('header,h1,h2,p,footer').allTextContents()

async function checkOffline(destination, expected) {
  const browser = await chromium.launch(
    process.env.PLAYWRIGHT_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE }
      : { channel: 'msedge' },
  )
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 640 } })
    const external = []
    const errors = []
    page.on('request', (req) => {
      if (req.url() !== pathToFileURL(destination).href) external.push(req.url())
    })
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(pathToFileURL(destination).href)
    assert.equal(await page.locator('script,img,video,iframe,link,object,form,a').count(), 0)
    assert.deepEqual(await readDocument(page), expected)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.emulateMedia({ forcedColors: 'active' })
    assert.deepEqual(await readDocument(page), expected)
    await page.emulateMedia({ forcedColors: null, media: 'print' })
    assert.equal(
      await page
        .locator('h2')
        .first()
        .evaluate((el) => getComputedStyle(el).breakAfter),
      'avoid',
    )
    const pdf = await page.pdf({ format: 'A4' })
    assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-')
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

export async function offlineReview(launch, quit) {
  const { api } = await import('../review-data.mjs')
  const app = await launch(true)
  const { page, pid, data } = app
  const quote = '  L = 80  ·  h = 0.1000  ·  Q = 1.06000\n\tΔ = −0.03750  '
  const claim =
    '−0.04000 < +0.04750 · 𝛍 <script>Ω</script> <img src="https://invalid.example/image"> & ' + '⍺'.repeat(380)
  const read = await openPilot(app, (p) => {
    const item = p.items.find((i) => i.id === 'finding')
    const src = p.items.find((i) => i.id === 'dataset')
    src.summary = table + '\nPRIVATE_MATERIAL'
    item.guidance = 'PRIVATE_GUIDANCE'
    item.assessment = {
      claim,
      assumptions: 'One pair at a time',
      limits: 'Six records',
      inputs: [api.dependency(src, 'Record 6', '80,0.1000,1.05625')],
    }
    api.saveAssessment(p, item.id, { ...item.assessment, claim: 'PRIVATE_CURRENT' })
    api.record(item, 'Objection', '', 'PRIVATE_OBJECTION')
    src.summary = 'Changed record 6'
  })
  const before = await read()
  const projection = page.getByRole('dialog', { name: 'Finding presentation' })
  await button(page, 'Knowledge graph').click()
  await button(page, 'Fit graph').click()
  await page.locator('.kg-point[data-id="finding"]').click()
  const panel = page.locator('.handoff-panel')
  await panel.locator('summary').press('Enter')
  const version = panel.getByLabel('Finding revision')
  const optional = panel.getByRole('checkbox')
  const save = button(panel, 'Save HTML…')
  const present = button(panel, 'Present')
  const preview = button(panel, 'Preview HTML')
  await optional.first().check()
  await preview.click()
  await present.waitFor()
  await version.selectOption({ index: 1 })
  assert.equal(await present.count(), 0)
  assert.equal(await panel.locator('iframe').count(), 0)
  assert.equal(await panel.locator('input:checked').count(), 0)
  await optional.nth(1).check()
  const text = field(panel, 'Excerpt 2')
  await text.fill('PRIVATE_SUPERSEDED')
  await page.evaluate(() => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      const result = normal(...args)
      if (String(args[0]).endsWith('/finding_handoff')) {
        window.fetch = normal
        await new Promise((resolve) => (window.releaseRecord = resolve))
        window.recordDelivered = result.then(() => true)
      }
      return result
    }
  })
  await preview.click()
  await page.waitForFunction(() => window.releaseRecord !== undefined)
  await text.fill(quote)
  await page.evaluate(async () => {
    window.releaseRecord()
    await Promise.resolve()
    await window.recordDelivered
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  assert.equal(await panel.locator('iframe').count(), 0)
  await preview.click()
  await present.waitFor()
  await text.fill('   ')
  assert.equal(await present.count(), 0)
  assert.equal(await save.count(), 0)
  await panel.getByText('Empty excerpt · withheld').waitFor()
  await text.fill(quote)
  await preview.click()
  const frame = panel.frameLocator('iframe')
  await frame.getByRole('heading', { name: 'Passage' }).waitFor()
  const expected = await readDocument(frame)
  assert.ok(expected.includes(claim) && expected.includes(quote))
  assert.ok(expected.some((t) => t.includes('unresolved')) && expected.some((t) => t.includes('withheld')))
  assert.ok(expected.some((t) => t.startsWith('Historical')))
  const html = await panel.locator('iframe').getAttribute('srcdoc')
  assert.doesNotMatch(html, /PRIVATE_|<script|<img|file:\/\/|managed\/|r3lemma-ui-/)
  assert.ok(!html.includes(before.id) && !html.includes(before.folder))
  assert.equal(await panel.locator('iframe').getAttribute('sandbox'), '')
  await save.press('Enter')
  await panel.locator('fieldset[disabled]').waitFor()
  assert.equal(native(pid, 'cancelPicker'), true)
  await panel.locator('.review-actions button:focus').waitFor()
  assert.ok(await focused(save))
  assert.equal(await panel.locator('iframe').getAttribute('srcdoc'), html)
  // Substitute only the path answer. The same renderer, approval, validation,
  // transaction and atomic file write used by the app must still run.
  const destination = path.join(data, 'offline-Δ.html')
  await page.evaluate((file) => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      if (decodeURIComponent(String(args[0])).endsWith('/plugin:dialog|save')) {
        window.fetch = normal
        return new Response(JSON.stringify(file), {
          headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' },
        })
      }
      return normal(...args)
    }
  }, destination)
  await save.click()
  await panel.getByText('Saved offline review.').waitFor()
  assert.equal(await readFile(destination, 'utf8'), html)
  await watchPresentation(present)
  await present.press('Enter')
  const article = projection.locator('article')
  await article.waitFor()
  assert.deepEqual(await readDocument(article), expected)
  const exit = button(projection, 'Exit presentation')
  assert.ok(await focused(exit))
  const bar = native(pid, 'bar').items
  assert.ok(
    bar.length === 4 && bar.every((item) => !item.enabled),
    JSON.stringify(bar.map((i) => [i.title, i.enabled])),
  )
  native(pid, 'command', 0, 0)
  native(pid, 'systemClose')
  await page.keyboard.press('Shift+F10')
  await page.keyboard.press('Control+Shift+n')
  await page.keyboard.press('Shift+Escape')
  await exit.evaluate((el) => {
    for (const payload of [{ repeat: true }, { isComposing: true }, { keyCode: 229 }])
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...payload }))
  })
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await page.keyboard.press('Shift+Tab')
  assert.ok(await focused(article))
  const client = await page.context().newCDPSession(page)
  for (const [width, height] of [
    [680, 520],
    [1180, 780],
    [720, 540],
  ]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 })
    await page.emulateMedia({
      forcedColors: width === 680 ? 'active' : 'none',
      reducedMotion: width === 1180 ? 'reduce' : 'no-preference',
    })
    await article.press('End')
    assert.deepEqual(await readDocument(article), expected)
    assert.ok(await article.evaluate((el) => el.clientWidth >= el.scrollWidth - 1))
  }
  await client.send('Emulation.clearDeviceMetricsOverride')
  await client.detach()
  const total = await finishPresentation(page)
  await page.keyboard.press('Escape')
  await projection.waitFor({ state: 'hidden' })
  assert.ok(await focused(present))
  assert.ok(native(pid, 'bar').items.every((item) => item.enabled))
  assert.deepEqual(await read(), before)
  await checkOffline(destination, expected)
  const { id, document, revision } = before
  document.items.find((i) => i.id === 'finding').assessment.claim = 'PRIVATE_NEWER'
  await invoke(page, 'save_document', { id, document, revision })
  await watchPresentation(present)
  await present.click()
  await projection.getByRole('alert').waitFor()
  assert.equal(await article.count(), 0)
  assert.doesNotMatch(await page.locator('body').innerText(), /PRIVATE_|Provider settings|Workspace/)
  await finishPresentation(page)
  await exit.click()
  await projection.waitFor({ state: 'hidden' })
  assert.ok(await focused(preview))
  assert.equal(await present.count(), 0)
  assert.equal(await save.count(), 0)
  assert.equal((await history(page, id)).length, 0)
  await quit()
  console.log(
    'Passed revision selection, delayed preview, precision, file cancellation, identical offline export and presentation, zero external loads, print, resize, native menu isolation, stale approval and ' +
      total +
      ' private frames.',
  )
}
