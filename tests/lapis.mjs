import assert from 'node:assert/strict'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'

// Hold the actual module. Both the script order and the computed canvas
// are checked with no React runtime on the page.
export async function firstFrame(page, host, theme, out, contrast = false) {
  const match = /\/assets\/index-[^/]+\.js$/
  let unblock
  const pause = new Promise((resolve) => {
    unblock = resolve
  })
  const hold = async (route) => {
    await pause
    await route.continue()
  }
  await page.route(match, hold)
  await page.reload({ waitUntil: 'commit' })
  try {
    await page.locator('#root > .startup').waitFor({ timeout: 5000 })
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--lp-paper'))
    const actual = await page.evaluate(() => {
      const root = document.documentElement
      return [
        root.dataset.theme,
        root.dataset.contrast,
        getComputedStyle(root).backgroundColor,
        !!document.querySelector('.shell'),
      ]
    })
    const paper = theme === 'light' ? 'rgb(255, 255, 255)' : contrast ? 'rgb(8, 14, 25)' : 'rgb(22, 28, 40)'
    assert.deepEqual(actual, [theme, String(contrast), paper, false])
    // WebView2's document.fonts.ready waits for the blocked module.
    const cdp = await page.context().newCDPSession(page)
    try {
      const { data } = await cdp.send('Page.captureScreenshot')
      const name = 'startup-' + host + '-' + theme + (contrast ? '-strong' : '') + '.png'
      await writeFile(path.join(out, name), Buffer.from(data, 'base64'))
    } finally {
      await cdp.detach()
    }
  } finally {
    unblock()
    await page.waitForLoadState()
    await page.unroute(match, hold)
  }
  await page.locator('.sidebar .brand img').waitFor()
  assert.deepEqual(
    await page.evaluate(() => {
      const { theme, contrast } = document.documentElement.dataset
      return [theme, contrast]
    }),
    [theme, String(contrast)],
  )
}

// Work from computed colors, multiplying opacity and compositing translucent
// ancestors. A low-contrast ancestor can invalidate an otherwise solid label.
export async function contrastChecks(page, selectors) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const results = await page.evaluate((selectors) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    function channels(value) {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = value
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data].map((x) => x / 255)
    }
    const over = (fg, bg) => {
      const alpha = fg[3] + bg[3] * (1 - fg[3])
      return [
        ...fg.slice(0, 3).map((v, i) => (alpha ? (v * fg[3] + bg[i] * bg[3] * (1 - fg[3])) / alpha : 0)),
        alpha,
      ]
    }
    const luma = (rgba) =>
      rgba
        .slice(0, 3)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a, b) => (Math.max(luma(a), luma(b)) + 0.05) / (Math.min(luma(a), luma(b)) + 0.05)
    const css = getComputedStyle(document.documentElement)
    const token = (key) => channels(css.getPropertyValue('--lp-' + key))
    const checks = []
    function check(a, b, min = 4.5) {
      checks.push([a + ' on ' + b, ratio(token(a), token(b)), min])
    }
    for (const bg of ['paper', 'rail', 'surface', 'selected', 'hover', 'press']) {
      for (const fg of ['ink', 'secondary', 'muted', 'accent', 'review', 'complete', 'danger', 'link'])
        check(fg, bg)
      for (const fg of ['edge', 'focus']) check(fg, bg, 3)
    }
    for (const state of ['review', 'complete', 'danger']) {
      for (const fg of [state, 'ink', 'secondary', 'muted']) check(fg, state + '-bg')
      check('focus', state + '-bg', 3)
    }
    for (const bg of ['accent', 'accent-hover', 'accent-press']) check('on-accent', bg)
    for (const selector of selectors) {
      const labels = [...document.querySelectorAll(selector)].filter(
        (el) => el.getClientRects().length && el.textContent.trim(),
      )
      if (!labels.length) throw Error('Missing label ' + selector)
      for (const label of labels) {
        let fg = channels(getComputedStyle(label).color),
          bg = [0, 0, 0, 0]
        for (let el = label; el; el = el.parentElement) {
          const s = getComputedStyle(el)
          const layer = channels(s.backgroundColor)
          fg = over(fg, layer)
          bg = over(bg, layer)
          fg[3] *= Number(s.opacity)
          bg[3] *= Number(s.opacity)
        }
        checks.push([selector, ratio(fg, bg), 4.5])
      }
    }
    return checks
  }, selectors)
  for (const [name, ratio, min] of results) assert.ok(ratio >= min, name + ' contrast ' + ratio + ' < ' + min)
  return results.slice(78)
}

// Capture the theme mutation itself. A settled screenshot misses the frames
// where a label can match the new background during a light/dark switch.
export async function changePalette(page, theme, change) {
  const record = await page.evaluateHandle(() => {
    const root = document.documentElement
    const result = []
    const observer = new MutationObserver(() => {
      observer.disconnect()
      result.push({
        theme: root.dataset.theme,
        colors: document
          .getAnimations()
          .filter((a) => a.transitionProperty?.endsWith('color'))
          .map((a) => a.transitionProperty),
      })
    })
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return result
  })
  try {
    await change()
    await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme)
    assert.deepEqual(await record.jsonValue(), [{ theme, colors: [] }])
    await page.waitForFunction(
      () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lp-response')) > 0,
    )
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  } finally {
    await record.dispose()
  }
}

export async function browserStartup(page, out) {
  await firstFrame(page, 'browser', 'dark', out)
  await contrastChecks(page, ['.side-label', '.saved'])
  for (const theme of ['light', 'dark']) {
    await changePalette(page, theme, () => page.getByTitle('Switch theme').click())
  }
  await page.route(
    '**/api/projects',
    (route) => route.fulfill({ status: 503, json: { error: 'Project read failed' } }),
    { times: 1 },
  )
  await page.reload()
  await page.getByText('Project read failed').waitFor()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.locator('.sidebar .brand img').waitFor()
  await page.evaluate(() => localStorage.setItem('research-theme', 'invalid'))
  await firstFrame(page, 'browser', 'dark', out)
  await page.evaluate(() => localStorage.setItem('research-theme', 'light'))
  await firstFrame(page, 'browser', 'light', out)
  await contrastChecks(page, ['.side-label', '.saved'])
  await page.evaluate(() => localStorage.removeItem('research-theme'))
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fail-preferences')) {
      Storage.prototype.getItem = Storage.prototype.setItem = () => {
        throw Error('Storage unavailable')
      }
    }
  })
  await page.evaluate(() => sessionStorage.setItem('fail-preferences', 'yes'))
  await firstFrame(page, 'browser', 'dark', out)
  await page.getByTitle('Switch theme').click()
  await page.getByText(/Could not save this preference/).waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.evaluate(() => sessionStorage.removeItem('fail-preferences'))
  await page.reload()
  await page.locator('.sidebar .brand img').waitFor()
}

export async function desktopStartup(page, out) {
  const valid = {
    version: 1,
    theme: 'dark',
    size: 15,
    width: 720,
    contrast: true,
    compact: false,
    folders: true,
    pane: 240,
    more: [],
  }
  const set = (data) => page.evaluate((data) => localStorage.setItem('r3lemma.display', JSON.stringify(data)), data)
  await page.emulateMedia({ colorScheme: 'light' })
  await set({ ...valid, pane: 99 })
  await firstFrame(page, 'desktop', 'light', out)
  for (const theme of ['light', 'dark']) {
    await set({ ...valid, theme })
    await firstFrame(page, 'desktop', theme, out, true)
    await contrastChecks(page, ['.side-label', '.desktop-storage'])
    assert.ok(
      await page.evaluate(
        async () =>
          (await document.fonts.load('32px "CMU Serif"')).length &&
          (await document.fonts.load('italic 32px "CMU Serif"')).length,
      ),
    )
  }
  await page.evaluate(() => localStorage.removeItem('r3lemma.display'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await firstFrame(page, 'desktop', 'dark', out)
  await contrastChecks(page, ['.side-label', '.desktop-storage'])
}
