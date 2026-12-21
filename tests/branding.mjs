// Lapis branding checks for the built browser app, the desktop executable and the Tauri icons.
// Usage: node tests/branding.mjs [browser|desktop]  (default: both). Screenshots go to .ui-test/.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { createApp } from '../server/index.mjs'
import { browserStartup, desktopStartup } from './lapis.mjs'

const parts = process.argv[2] ? [process.argv[2]] : ['browser', 'desktop']
const out = path.resolve('.ui-test')
const brand = (name) => readFile(path.join('assets', 'brand', 'lapis', name), 'utf8')
// Fill colors that identify each artwork. Dark arms, light arms, gold tips.
const LIGHT = { research: '#295DCB', review: '#1B3CAA', repeat: '#122968', gold: '#C18C2F' }
const DARK = { research: '#91B9FF', review: '#507FFD', repeat: '#3B62E1', gold: '#F3C563' }
const ICON = { field: '#193AA3', arm: '#FCFBF6', gold: '#FFCF65' }
const results = {}
const directory = await mkdtemp(path.join(tmpdir(), 'r3lemma-branding-'))
await mkdir(out, { recursive: true })

// Count opaque pixels within ~40 RGB units of each palette color after scaling the image to size × size.
function count(page, src, size, palette) {
  return page.evaluate(
    async ({ src, size, palette }) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
      const g = canvas.getContext('2d')
      g.drawImage(img, 0, 0, size, size)
      const d = g.getImageData(0, 0, size, size).data
      const rgb = Object.entries(palette).map(([k, h]) => [
        k,
        [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
      ])
      const counts = Object.fromEntries(rgb.map(([k]) => [k, 0]))
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue
        let best,
          err = Infinity
        for (const [k, [r, gr, b]] of rgb) {
          const e = (d[i] - r) ** 2 + (d[i + 1] - gr) ** 2 + (d[i + 2] - b) ** 2
          if (e < err) [best, err] = [k, e]
        }
        if (err < 1600) counts[best]++
      }
      return counts
    },
    { src, size, palette },
  )
}

// Every arm and the gold tip must keep visible pixels at the smallest sizes.
async function legible(page, src, palette, label) {
  for (const size of [16, 27]) {
    const counts = await count(page, src, size, palette)
    results[`${label} @${size}px`] = counts
    // The gold tip covers about 2 × 2 px at 16 px, so one pure-gold pixel is the floor there.
    for (const [k, n] of Object.entries(counts))
      assert.ok(n >= (k === 'gold' ? 1 : 2), `${label} at ${size}px lost ${k}: ${JSON.stringify(counts)}`)
  }
}

const svgUrl = (text) => 'data:image/svg+xml,' + encodeURIComponent(text)

function icoFrames(buffer) {
  const frames = {}
  for (let i = 0; i < buffer.readUInt16LE(4); i++) {
    const at = 6 + 16 * i
    const size = buffer[at] || 256
    const bytes = buffer.subarray(
      buffer.readUInt32LE(at + 12),
      buffer.readUInt32LE(at + 12) + buffer.readUInt32LE(at + 8),
    )
    frames[size] = 'data:image/png;base64,' + bytes.toString('base64')
  }
  return frames
}

// Sidebar: the full r3lemma logo for the active theme, 27 px tall at its original aspect ratio, announced once.
async function brandChecks(page, theme) {
  assert.equal(await page.title(), 'r3lemma')
  const img = page.locator('.sidebar .brand img')
  const src = await img.getAttribute('src')
  assert.ok(src.startsWith('data:image/svg+xml'), 'The sidebar logo should be bundled inline')
  const svg = decodeURIComponent(src)
  const expected = theme === 'light' ? LIGHT : DARK
  assert.ok(/id=.wordmark./.test(svg) && svg.includes(expected.research), `Expected the ${theme} logo`)
  assert.ok(svg.includes(theme === 'light' ? '#101F43' : '#FAF9F4'), `Expected the ${theme} wordmark color`)
  assert.equal(await img.getAttribute('alt'), 'r3lemma')
  const box = await img.boundingBox()
  assert.equal(box.height, 27)
  assert.ok(
    Math.abs(box.width / box.height - 632 / 128) < 0.01,
    `Logo aspect ratio changed: ${box.width}×${box.height}`,
  )
  assert.ok(await img.evaluate((e) => e.complete && e.naturalWidth > 0))
  const tree = await page.locator('.sidebar .brand').ariaSnapshot()
  assert.equal(tree.match(/r3lemma/g).length, 1, tree)
  assert.ok(await page.getByRole('button', { name: 'Collapse sidebar (Ctrl+B)', exact: true }).isVisible())
  // The interface accent follows the lapis palette.
  const accent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  )
  assert.equal(accent, theme === 'light' ? '#1b3caa' : '#91b9ff')
  return src
}

async function markIs(img, theme) {
  const svg = decodeURIComponent(await img.getAttribute('src'))
  assert.ok(
    !/id=.wordmark./.test(svg) && svg.includes((theme === 'light' ? LIGHT : DARK).research),
    `Expected the ${theme} mark`,
  )
  assert.equal(await img.getAttribute('alt'), '')
}

async function toggleTheme(page, to) {
  const preference = page.getByRole('combobox', { name: 'Appearance' })
  if (await preference.count()) await preference.selectOption(to)
  else await page.getByRole('button', { name: 'Switch theme', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), to)
}

async function browser() {
  await stat('dist/index.html')
  const app = createApp({
    directory: path.join(directory, 'browser'),
    providers: async () => [],
    execute: async () => {
      throw new Error('No providers in branding tests')
    },
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const origin = 'http://127.0.0.1:' + app.address().port
  const edge = await chromium.launch(
    process.env.PLAYWRIGHT_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE }
      : { channel: 'msedge' },
  )
  try {
    // The OS asks for light. The app's saved theme (default dark) must win.
    const context = await edge.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' })
    const page = await context.newPage()
    const requests = []
    const errors = []
    page.on('request', (r) => requests.push(r.url()))
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(origin)
    await page.locator('.sidebar .brand img').waitFor()

    await browserStartup(page, out)
    const favicon = await page.locator('link[rel="icon"]').getAttribute('href')
    const served = await (await page.request.get(new URL(favicon, origin).href)).text()
    assert.equal(served, await brand('app-icon.svg'), 'The favicon should be the square app icon')

    await brandChecks(page, 'dark')
    await page.screenshot({ path: path.join(out, 'branding-browser-dark.png') })
    await page
      .locator('.sidebar .brand')
      .screenshot({ path: path.join(out, 'branding-browser-brand-dark.png') })
    await toggleTheme(page, 'light')
    await brandChecks(page, 'light')
    await page.screenshot({ path: path.join(out, 'branding-browser-light.png') })
    await page
      .locator('.sidebar .brand')
      .screenshot({ path: path.join(out, 'branding-browser-brand-light.png') })

    // Reopen with the OS asking for dark: the saved light theme stays.
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    await page.locator('.sidebar .brand img').waitFor()
    await brandChecks(page, 'light')
    await toggleTheme(page, 'dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.reload()
    await page.locator('.sidebar .brand img').waitFor()
    await brandChecks(page, 'dark')

    const external = requests.filter((u) => !u.startsWith(origin + '/') && !u.startsWith('data:'))
    assert.deepEqual(external, [], 'The browser app made external requests')
    assert.deepEqual(errors, [])
    results['browser requests'] = requests.length

    // Legibility at 16 and 27 px, rendered from the bundled marks and the Tauri icons.
    const light = svgUrl(await brand('mark.svg'))
    const dark = svgUrl(await brand('mark-on-dark.svg'))
    await legible(page, light, LIGHT, 'light mark')
    await legible(page, dark, DARK, 'dark mark')
    await legible(page, svgUrl(await brand('app-icon.svg')), ICON, 'app icon')
    const frames = icoFrames(await readFile('src-tauri/icons/icon.ico'))
    assert.deepEqual(
      Object.keys(frames)
        .map(Number)
        .sort((a, b) => a - b),
      [16, 24, 32, 48, 64, 256],
    )
    for (const size of [16, 32]) {
      const counts = await count(page, frames[size], size, ICON)
      results[`icon.ico ${size}px frame`] = counts
      for (const [k, n] of Object.entries(counts)) assert.ok(n >= 1, `icon.ico ${size}px lost ${k}`)
    }
    // The ICO and PNG must be rasterized from app-icon.svg: compare them with the browser's rendering.
    const png = 'data:image/png;base64,' + (await readFile('src-tauri/icons/icon.png')).toString('base64')
    const diff = (a, b, size) =>
      page.evaluate(
        async ({ a, b, size }) => {
          const pixels = async (src) => {
            const img = new Image()
            img.src = src
            await img.decode()
            const c = Object.assign(document.createElement('canvas'), { width: size, height: size })
            c.getContext('2d').drawImage(img, 0, 0, size, size)
            return c.getContext('2d').getImageData(0, 0, size, size).data
          }
          const [x, y] = [await pixels(a), await pixels(b)]
          let sum = 0
          for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i])
          return sum / x.length
        },
        { a, b, size },
      )
    const source = svgUrl(await brand('app-icon.svg'))
    results['icon.png vs app-icon.svg (mean abs diff)'] = await diff(png, source, 512)
    results['icon.ico 256 vs app-icon.svg (mean abs diff)'] = await diff(frames[256], source, 256)
    assert.ok(results['icon.png vs app-icon.svg (mean abs diff)'] < 3)
    assert.ok(results['icon.ico 256 vs app-icon.svg (mean abs diff)'] < 3)

    // A contact sheet of the actual pixels at 16 and 27 px, enlarged 6× without smoothing.
    const sheet = await context.newPage()
    await sheet.setContent('<body style="margin:0;font:12px sans-serif"></body>')
    await sheet.evaluate(
      async (rows) => {
        for (const [label, src, bg] of rows) {
          const row = document.createElement('div')
          row.style.cssText = `display:flex;gap:16px;align-items:center;padding:10px;background:${bg};color:${bg === '#fff' ? '#000' : '#fff'}`
          row.append(Object.assign(document.createElement('b'), { textContent: label, style: 'width:120px' }))
          for (const size of [16, 27]) {
            const img = new Image()
            img.src = src
            await img.decode()
            const c = Object.assign(document.createElement('canvas'), { width: size, height: size })
            c.getContext('2d').drawImage(img, 0, 0, size, size)
            c.style.cssText = `width:${size * 6}px;image-rendering:pixelated`
            const raw = Object.assign(new Image(size, size), { src })
            row.append(raw, c)
          }
          document.body.append(row)
        }
      },
      [
        ['mark.svg', light, '#fff'],
        ['mark-on-dark.svg', dark, '#131618'],
        ['app-icon.svg', source, '#fff'],
        ['icon.ico 16', frames[16], '#fff'],
        ['icon.ico 32', frames[32], '#131618'],
      ],
    )
    await sheet.screenshot({ path: path.join(out, 'branding-sizes.png'), fullPage: true })
  } finally {
    await edge.close()
    app.close()
  }
}

// Win32: read the icons Windows uses for the window, the taskbar button and the executable file.
function nativeIcons(pid, exe, prefix) {
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W {
  [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr GetClassLongPtrW(IntPtr h, int i);
}
'@
$h = (Get-Process -Id ${pid}).MainWindowHandle
if ($h -eq [IntPtr]::Zero) { throw 'No main window' }
$icons = [ordered]@{
  'window-big' = [W]::SendMessageW($h, 0x7F, [IntPtr]1, [IntPtr]0)
  'window-small' = [W]::SendMessageW($h, 0x7F, [IntPtr]0, [IntPtr]0)
  'class-big' = [W]::GetClassLongPtrW($h, -14)
  'class-small' = [W]::GetClassLongPtrW($h, -34)
}
$report = [ordered]@{ title = (Get-Process -Id ${pid}).MainWindowTitle }
function Measure-Icon($bitmap, $name) {
  $bitmap.Save('${out.replaceAll('\\', '/')}/${prefix}-' + $name + '.png')
  $c = [ordered]@{ size = $bitmap.Width; field = 0; arm = 0; gold = 0; mint = 0 }
  $palette = @{ field = 0x193AA3; arm = 0xFCFBF6; gold = 0xFFCF65; mint = 0x63D9BB }
  for ($x = 0; $x -lt $bitmap.Width; $x++) { for ($y = 0; $y -lt $bitmap.Height; $y++) {
    $p = $bitmap.GetPixel($x, $y); if ($p.A -lt 200) { continue }
    foreach ($k in $palette.Keys) { $v = $palette[$k]
      $e = [math]::Pow($p.R - (($v -shr 16) -band 255), 2) + [math]::Pow($p.G - (($v -shr 8) -band 255), 2) + [math]::Pow($p.B - ($v -band 255), 2)
      if ($e -lt 900) { $c[$k]++ } } } }
  $c
}
foreach ($k in $icons.Keys) {
  if ($icons[$k] -eq [IntPtr]::Zero) { $report[$k] = $null; continue }
  $report[$k] = Measure-Icon ([System.Drawing.Icon]::FromHandle($icons[$k]).ToBitmap()) $k
}
$report['exe'] = Measure-Icon ([System.Drawing.Icon]::ExtractAssociatedIcon('${exe}').ToBitmap()) 'exe'
$report | ConvertTo-Json -Compress -Depth 3`
  return JSON.parse(
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
    }),
  )
}

async function desktop() {
  const executable = path.resolve(process.env.R3LEMMA_EXE || 'src-tauri/target/release/r3lemma.exe')
  await stat(executable)
  const registry = path.join(directory, 'registry')
  const profile = path.join(directory, 'webview')
  let app, browser, page
  const requests = []
  async function launch() {
    await rm(path.join(profile, 'EBWebView', 'DevToolsActivePort'), { force: true })
    // The conversation composer discovers installed CLIs on launch. A branding
    // check has no reason to invoke the developer's providers.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path'),
    )
    app = spawn(executable, [], {
      windowsHide: true,
      stdio: 'inherit',
      env: {
        ...env,
        PATH: directory,
        R3LEMMA_DATA: registry,
        WEBVIEW2_USER_DATA_FOLDER: profile,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0',
      },
    })
    await once(app, 'spawn')
    const deadline = Date.now() + 30000
    while (!browser && Date.now() < deadline) {
      assert.equal(app.exitCode, null, 'The desktop app exited during startup')
      const port = Number(
        (await readFile(path.join(profile, 'EBWebView', 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
          '\n',
        )[0],
      )
      if (port) browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
      else await delay(100)
    }
    assert.ok(browser, 'WebView2 did not publish its debugging port')
    const context = browser.contexts()[0]
    page = context.pages()[0] || (await context.waitForEvent('page'))
    page.setDefaultTimeout(8000)
    page.on('request', (r) => requests.push(r.url()))
    await page.locator('.desktop .sidebar .brand img').waitFor()
  }
  async function quit() {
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
    await once(app, 'exit', { signal: AbortSignal.timeout(15000) })
    await browser.close().catch(() => {})
    browser = undefined
  }
  const welcome = () => page.locator('.desktop main img[width="42"]')
  try {
    await launch()
    // Reload once so every request of a full page load is recorded.
    await page.reload()
    await page.locator('.desktop .sidebar .brand img').waitFor()
    await desktopStartup(page, out)
    const native = nativeIcons(app.pid, executable, 'branding-native')
    results['native icons'] = native
    assert.equal(native.title, 'r3lemma', 'Unexpected Windows title bar text')
    // Tauri sets the small window icon. Without a big window or class icon, the taskbar uses the executable's icon.
    for (const k of ['window-small', 'exe']) assert.ok(native[k], `Windows reported no ${k} icon`)
    for (const [k, n] of Object.entries(native)) {
      if (!n || k === 'title') continue
      assert.ok(
        n.field > 0 && n.arm > 0 && n.gold > 0 && n.mint === 0,
        `${k} is not the lapis icon: ${JSON.stringify(n)}`,
      )
    }

    const preference = page.getByRole('combobox', { name: 'Appearance' })
    assert.equal(await preference.inputValue(), 'system')
    const composer = page.getByRole('textbox', { name: 'Your question' })
    await composer.fill('Draft with selection')
    await composer.evaluate((el) => el.setSelectionRange(6, 10))
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.waitForFunction((t) => document.documentElement.dataset.theme === t, scheme)
      await brandChecks(page, scheme)
      await markIs(welcome(), scheme)
      assert.deepEqual(
        await composer.evaluate((el) => [el === document.activeElement, el.selectionStart, el.selectionEnd]),
        [true, 6, 10],
      )
    }
    await page.keyboard.press('Control+,')
    const settings = page.getByRole('dialog', { name: 'Provider settings' })
    await settings.waitFor()
    await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active', reducedMotion: 'reduce' })
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
    assert.ok(
      await settings.evaluate(
        (el) =>
          el.contains(document.activeElement) &&
          matchMedia('(forced-colors: active)').matches &&
          matchMedia('(prefers-reduced-motion: reduce)').matches,
      ),
    )
    await page.screenshot({ path: path.join(out, 'branding-desktop-contrast.png') })
    await page.keyboard.press('Escape')
    await settings.waitFor({ state: 'hidden' })
    assert.equal(await composer.inputValue(), 'Draft with selection')
    await composer.fill('')
    await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'none', reducedMotion: 'no-preference' })
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    assert.deepEqual(Object.values(await welcome().boundingBox()).slice(2), [42, 42])
    await page.screenshot({ path: path.join(out, 'branding-desktop-dark.png') })
    await toggleTheme(page, 'light')
    await brandChecks(page, 'light')
    await markIs(welcome(), 'light')
    await page.screenshot({ path: path.join(out, 'branding-desktop-light.png') })

    // Relaunch with WebView2 told the OS prefers dark: the saved light theme wins.
    await quit()
    await launch()
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    await page.locator('.desktop .sidebar .brand img').waitFor()
    await brandChecks(page, 'light')
    await markIs(welcome(), 'light')
    await page.screenshot({ path: path.join(out, 'branding-desktop-relaunch-light.png') })
    await toggleTheme(page, 'dark')

    const external = requests.filter((u) => !/^(https?:\/\/(tauri|ipc)\.localhost\/|data:|ipc:)/.test(u))
    assert.deepEqual(external, [], 'The desktop app made external requests')
    results['desktop requests'] = requests.length
    await quit()
  } finally {
    if (app && app.exitCode === null) app.kill()
  }
}

try {
  for (const part of parts) await { browser, desktop }[part]()
  console.log(JSON.stringify(results, null, 2))
  console.log(`Branding checks passed (${parts.join(', ')}). Screenshots in ${out}`)
} finally {
  await rm(directory, { recursive: true, force: true }).catch(() => {})
}
