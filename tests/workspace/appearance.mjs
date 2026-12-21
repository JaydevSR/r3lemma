import { modelTrigger } from '../model-picker.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { button, field, box, focused, projects, history, table, invoke } from './controls.mjs'
import { excerpt } from '../desktop-conversation.mjs'
import { changePalette, contrastChecks } from '../lapis.mjs'

async function target(locator, minimum) {
  const box = await locator.boundingBox()
  assert.ok(box && box.width >= minimum && box.height >= minimum, JSON.stringify(box))
  assert.ok(
    await locator.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return [
        [5, 5],
        [width - 5, 5],
        [width - 5, height - 5],
        [5, height - 5],
      ].every(([dx, dy]) => el.contains(document.elementFromPoint(x + dx, y + dy)))
    }),
    'Hit area is obstructed',
  )
}

export async function controls(launch, quit) {
  const { page } = await launch(true, true)
  const draft = box(page)
  const press = (name) => button(page, name).click()
  await draft.fill('How does the step change Q?')
  await press('Save locally')
  await page.locator('.turn').first().waitFor()
  await draft.fill('Keep this question')
  await draft.press('Control+k')
  const search = field(page, 'Find in project')
  await search.waitFor()
  assert.ok(await focused(search))
  assert.ok(
    await search.evaluate((el) => {
      const css = getComputedStyle(el.parentElement)
      // Chromium snaps strokes down to physical pixels at e.g. 125% scaling.
      return (
        getComputedStyle(el).outlineStyle === 'none' &&
        css.outlineStyle === 'solid' &&
        css.getPropertyValue('--lp-ring').trim() === '2px' &&
        Math.round(parseFloat(css.outlineWidth) * devicePixelRatio) === Math.floor(2 * devicePixelRatio)
      )
    }),
  )
  await search.fill('missing ]()> & .')
  await page.getByText('No matching items.', { exact: true }).waitFor()
  assert.equal(await search.getAttribute('aria-activedescendant'), null)
  await search.fill('step')
  await page.locator('.project-hits button').first().waitFor()
  assert.equal(await page.locator('.project-hits mark').first().textContent(), 'step')
  assert.ok(
    await search.evaluate(
      (el) =>
        document.getElementById(el.getAttribute('aria-activedescendant'))?.getAttribute('aria-selected') === 'true',
    ),
  )
  await search.press('Tab')
  const clear = button(page, 'Clear search')
  assert.ok(await focused(clear))
  await clear.press('Space')
  assert.ok(await focused(search))
  assert.equal(await search.inputValue(), '')
  await search.fill('>')
  const disabled = page.locator('.project-hits [aria-disabled="true"]').first()
  await disabled.waitFor()
  assert.ok(
    await disabled.evaluate((e) => document.getElementById(e.getAttribute('aria-describedby'))?.innerText.trim()),
  )
  const active = page.locator('.project-hits [aria-selected=true]')
  const first = await active.getAttribute('id')
  await search.dispatchEvent('compositionstart')
  await search.press('ArrowUp')
  await search.press('Enter')
  await search.dispatchEvent('compositionend')
  await search.press('Shift+ArrowUp')
  assert.equal(await active.getAttribute('id'), first)
  await search.press('ArrowUp')
  assert.notEqual(await active.getAttribute('id'), first)
  assert.ok(
    await active.evaluate((el) => {
      const row = el.getBoundingClientRect(),
        box = el.closest('[role=listbox]').getBoundingClientRect()
      return row.top >= box.top && row.bottom <= box.bottom
    }),
  )
  await search.press('ArrowDown')
  assert.equal(await active.getAttribute('id'), first)
  await disabled.focus()
  await page.keyboard.press('Enter')
  assert.ok(await search.isVisible())
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden' })
  assert.ok(await focused(draft))

  const cdp = await page.context().newCDPSession(page)
  for (const coarse of [false, true]) {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: coarse })
    await page.waitForFunction((value) => matchMedia('(pointer: coarse)').matches === value, coarse)
    await target(draft, coarse ? 44 : 24)
    await modelTrigger(page, 'Conversation model').press('Enter')
    const models = page.getByRole('combobox', { name: 'Search models' })
    await models.waitFor()
    await target(models, coarse ? 44 : 24)
    await models.press('Escape')
    await models.waitFor({ state: 'hidden' })
    await excerpt(page, 'Left', 'First sample')
    await excerpt(page, 'Right', 'Second sample')
    const left = button(page, 'Remove Left')
    const right = button(page, 'Remove Right')
    await button(page, 'Left').focus()
    await page.keyboard.press('Tab')
    assert.ok(await focused(left))
    await target(left, coarse ? 44 : 24)
    await left.press('Space')
    assert.ok(await focused(right))
    await target(right, coarse ? 44 : 24)
    await right.press('Space')
    assert.ok(await focused(draft))
    assert.equal(await draft.inputValue(), 'Keep this question')
  }
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await cdp.detach()
  await modelTrigger(page, 'Conversation model').click()
  const picker = page.locator('[data-model-picker-content]')
  await button(picker, 'Simulation').click()
  await picker.locator('[data-model-id="Sim Analyst"]').click()
  await page.waitForSelector('button[aria-label="Send"]:enabled')
  await page.mouse.move(1, 1)
  for (const theme of ['light', 'dark']) {
    await page.getByLabel('Appearance', { exact: true }).selectOption(theme)
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.transitionProperty)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    await contrastChecks(page, ['.side-label', '.desktop-storage', '.saved', '.project small', '.send-key'])
    assert.ok(
      await page
        .locator('.send-key')
        .evaluate((el) => getComputedStyle(el).color === getComputedStyle(el.parentElement).color),
    )
  }
  await page.emulateMedia({ forcedColors: 'active' })
  await draft.focus()
  assert.equal(await page.locator('.ask-box').evaluate((el) => getComputedStyle(el).outlineStyle), 'dashed')
  await contrastChecksForForcedButton(page)
  const [project] = await projects(page)
  assert.deepEqual(await history(page, project.id), [])
  await draft.fill('')
  await quit()
  console.log(
    'Passed control contrast, forced colors, Find, disabled explanation, coarse targets and keyboard removal.',
  )
}

async function contrastChecksForForcedButton(page) {
  const colors = await page.locator('.send-key').evaluate((el) => {
    const test = document.createElement('span')
    test.style.cssText = 'forced-color-adjust:none;color:ButtonText;background:ButtonFace'
    document.body.appendChild(test)
    const result = [
      getComputedStyle(el).color,
      getComputedStyle(el.parentElement).backgroundColor,
      getComputedStyle(test).color,
      getComputedStyle(test).backgroundColor,
    ]
    test.remove()
    return result
  })
  assert.deepEqual(colors.slice(0, 2), colors.slice(2))
}

export async function layers(launch, quit) {
  const { page } = await launch(true, true)
  const q = box(page)
  const dialog = page.locator('dialog[open]')
  const popup = page.locator('.model-popup:not([inert])')
  const search = page.getByRole('combobox', { name: 'Search models' })
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  const escape = () => page.keyboard.press('Escape')
  const closed = () => popup.waitFor({ state: 'hidden' })
  await q.fill('Keep this draft')
  await page.evaluate(() => {
    window.effects = []
    document.addEventListener(
      'transitionrun',
      (e) => {
        const target = e.target
        if (e.propertyName !== 'transform' || !target.matches('.ws-popup,.dialog-sheet')) return
        window.effects.push([target.className, getComputedStyle(target).transitionDuration])
      },
      true,
    )
  })
  for (const nested of [false, true]) {
    if (nested) {
      await button(page, 'Settings').click()
      await button(dialog, 'Model defaults').click()
    }
    const trigger = modelTrigger(page, nested ? 'Default model' : 'Conversation model')
    await trigger.click()
    await search.waitFor()
    await frame()
    assert.equal(await popup.count(), 1)
    assert.ok(await focused(search))
    assert.equal(await popup.evaluate((el) => !!el.closest('dialog')), nested)
    assert.ok(await popup.evaluate((el) => getComputedStyle(el).getPropertyValue('--transform-origin').length > 0))
    assert.ok(await popup.evaluate((el) => getComputedStyle(el.parentElement).transitionDuration === '0s'))
    for (const options of [{ isComposing: true }, { repeat: true }, { keyCode: 229 }]) {
      await search.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', ...options })
      assert.ok(await popup.isVisible())
    }
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 13; i++) {
        await page.keyboard.press(key)
        assert.ok(await popup.evaluate((el) => el.contains(document.activeElement)), key + ' escaped the picker')
      }
    }
    await escape()
    await closed()
    await frame()
    assert.ok(await focused(trigger))
    assert.equal(await dialog.count(), Number(nested))
    await trigger.press('Enter')
    await search.waitFor()
    assert.equal(await popup.evaluate((el) => getComputedStyle(el).transitionDuration), '0s')
    await search.click()
    assert.equal(await popup.evaluate((el) => el.getAnimations().length), 0)
    await button(popup, 'Done').click()
    await closed()
    // Reopen while closing. Only the open popup can participate in hit testing.
    for (let i = 0; i < 10; i++) {
      await trigger.click()
      await popup.waitFor()
      assert.equal(await popup.count(), 1)
      if (i % 2 === 0) await frame()
      await button(popup, 'Done').evaluate((el) => el.click())
      await closed()
      assert.equal(await page.locator('.ws-popup[data-ending-style]:not([inert])').count(), 0)
    }
    await trigger.click()
    await search.waitFor()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await frame()
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await frame()
    assert.equal(await popup.evaluate((el) => el.getAnimations().length), 0)
    await escape()
    await closed()
    if (nested) {
      assert.ok(await dialog.isVisible())
      assert.ok(await focused(trigger))
      await escape()
      await dialog.waitFor({ state: 'hidden' })
    }
  }
  const effects = await page.evaluate(() => window.effects)
  assert.ok(
    effects.some(([name, t]) => name.includes('ws-popup') && t.includes('0.14s')),
    JSON.stringify(effects),
  )
  assert.ok(
    effects.some(([name, t]) => name.includes('dialog-sheet') && t.includes('0.2s')),
    JSON.stringify(effects),
  )
  assert.equal(await q.inputValue(), 'Keep this draft')
  assert.deepEqual(await projects(page), [])
  await q.fill('')
  await quit()
  console.log(
    'Passed nested and body popovers, interruption, timing, Tab containment, composition, repeat and live reduced motion.',
  )
}

// A 1px source stretched to the whole tab can snap to two physical pixels
// before scaling. DOM bounds still agree, so measure the painted line too.
async function paintedMarker(page, cdp) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const bounds = await page.evaluate(async (data) => {
    const rule = document.querySelector('.view-marker')
    const tab = document.querySelector('.views [aria-current]').getBoundingClientRect()
    const line = rule.getBoundingClientRect()
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const sx = image.width / innerWidth
    const sy = image.height / innerHeight
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(image, 0, 0)
    image.close()
    const rgb = getComputedStyle(rule).backgroundColor.match(/\d+/g).slice(0, 3).map(Number)
    const start = Math.max(0, Math.floor(line.top * sy) - 1)
    const end = Math.min(canvas.height, Math.ceil(line.bottom * sy) + 1)
    const rows = pen.getImageData(0, start, canvas.width, end - start).data
    let best = []
    for (let y = 0; y < end - start; y++) {
      const row = []
      for (let x = 0; x < canvas.width; x++) {
        const i = 4 * (y * canvas.width + x)
        if (rgb.every((v, j) => Math.abs(v - rows[i + j]) < 22)) row.push(x)
      }
      if (row.length > best.length) best = row
    }
    return {
      expected: [tab.left * sx, tab.right * sx],
      painted: [best[0], best.at(-1) + 1],
      scale: sx,
    }
  }, data)
  for (const i of [0, 1]) assert.ok(Math.abs(bounds.expected[i] - bounds.painted[i]) < 2.5, JSON.stringify(bounds))
}

export async function frame(launch, quit) {
  const { page } = await launch(true, true)
  const cdp = await page.context().newCDPSession(page)
  const resize = (width, height = 520) =>
    cdp.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 })
  const tick = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  await resize(680)
  const visibleMark = () =>
    page.locator('.ask-heading img').evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return document.elementFromPoint(x + width / 2, y + height / 2) === el
    })
  await tick()
  assert.ok(await visibleMark())
  await resize(1180, 780)
  await box(page).fill('Study version one')
  await button(page, 'Save locally').click()
  await page.locator('.turn').first().waitFor()
  const divider = page.getByRole('region', { name: 'Resize Projects' }).getByRole('separator')
  await divider.waitFor()
  assert.equal(await divider.getAttribute('aria-valuenow'), '240')
  await divider.press('Home')
  assert.equal(await divider.getAttribute('aria-valuenow'), '210')
  await divider.press('End')
  assert.equal(await divider.getAttribute('aria-valuenow'), '480')
  await divider.press('Enter')
  const rect = await divider.boundingBox()
  await page.mouse.move(rect.x + 3, rect.y + 180)
  await page.mouse.down()
  await page.mouse.move(rect.x + 70, rect.y + 180)
  await divider.dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  assert.equal(await divider.getAttribute('aria-valuenow'), '240')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const result = await page.evaluate(async () => {
    const tabs = document.querySelectorAll('.views button')
    const marker = document.querySelector('.view-marker')
    const click = async (n) => {
      tabs[n].click()
      await Promise.resolve()
    }
    const changes = []
    await click(0)
    for (const [at, target] of [
      [70, 2],
      [135, 0],
    ]) {
      const animation = marker.getAnimations()[0]
      animation.pause()
      animation.currentTime = at
      const a = marker.getBoundingClientRect()
      await click(target)
      const next = marker.getAnimations()[0]
      next.pause()
      next.currentTime = 0
      const b = marker.getBoundingClientRect()
      changes.push({
        duration: animation.effect.getTiming().duration,
        delta: Math.max(Math.abs(a.x - b.x), Math.abs(a.width - b.width)),
      })
    }
    return changes
  })
  for (const change of result) {
    assert.equal(change.duration, 200)
    assert.ok(change.delta < 0.2, JSON.stringify(change))
  }
  await page.keyboard.press('Shift+Tab')
  const marker = page.locator('.view-marker')
  assert.equal(await marker.evaluate((el) => el.getAnimations().length), 0)
  for (const name of ['Project tree', 'Knowledge graph', 'References', 'Conversation']) {
    await button(page, name).press('Enter')
    await tick()
    assert.equal(await marker.evaluate((el) => el.getAnimations().length), 0)
    assert.equal(await page.locator('.view-frame h1').count(), 1)
  }
  for (const width of [1440, 1180, 1040, 981, 980, 924, 861, 860, 859, 720, 680]) {
    await resize(width)
    await tick()
    const issues = await page.evaluate(() => {
      const box = document.querySelector('.view-marker').getBoundingClientRect()
      const tab = document.querySelector('.views [aria-current]').getBoundingClientRect()
      const failed = [...document.querySelectorAll('.appbar,.views,.workspace-status,.ask-box')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className)
      if (Math.max(Math.abs(box.left - tab.left), Math.abs(box.width - tab.width)) > 0.2) failed.push('marker')
      return failed
    })
    assert.deepEqual(issues, [], 'Width ' + width + ' ' + issues.join(', '))
  }
  await page.emulateMedia({ forcedColors: 'none' })
  for (const scale of [1, 1.25, 1.5, 1.75, 2, 2.5]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 680,
      height: 520,
      mobile: false,
      deviceScaleFactor: scale,
    })
    await tick()
    await paintedMarker(page, cdp)
  }
  await resize(680)
  await button(page, 'Show projects').click()
  await button(page, 'Find in project').click()
  await field(page, 'Find in project').waitFor()
  await page.keyboard.press('Escape')
  await field(page, 'Find in project').waitFor({ state: 'hidden' })
  await cdp.detach()
  await quit()
  console.log(
    'Passed desktop width boundaries, heading, splitter cancellation, pixel alignment at six display scales, marker reversal, keyboard bypass and drawer search.',
  )
}

export async function composition(launch, quit) {
  const { page } = await launch(true, true)
  const draft = box(page)
  const cdp = await page.context().newCDPSession(page)
  const resize = (width, height) =>
    cdp.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 })
  await resize(680, 520)
  await draft.waitFor()
  assert.ok(await focused(draft))
  await draft.fill('Can system size alone explain the change in Q?')
  const add = button(page, 'Add context')
  await add.press('Enter')
  const popup = page.getByRole('dialog', { name: 'Add context' })
  const first = button(popup, 'Add excerpt')
  await first.waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent === 'Add excerpt')
  await first.press('ArrowDown')
  assert.ok(await focused(button(popup, 'Attach files or conversation')))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Add context')
  await excerpt(page, 'Six measurements', table)
  await composerAction(page, 'Paste answer')
  await field(page, 'External answer').fill(
    'No. At fixed L = 10, reducing the time step lowers Q from 1.10000 to 1.05625.\n\nIncreasing L at fixed h = 0.1000 produces the same decrease of 0.04375. Both inputs matter in these measurements.',
  )
  await button(page, 'Save exchange').click()
  await page.locator('.answer').first().waitFor()
  const p = (await projects(page))[0]
  await draft.fill('Does size have the same effect at the smaller time step?')
  if (!(await page.locator('.attachments').count())) await excerpt(page, 'Six measurements', table)
  await modelTrigger(page, 'Conversation model').click()
  await button(page.locator('[data-model-picker-content]'), 'Simulation').click()
  await page.locator('[data-model-id="Sim Analyst"]').click()
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  await page.locator('.model-backdrop').waitFor({ state: 'hidden' })
  await draft.focus()
  const checkVisible = async () => {
    const bad = await page.locator('.question-input,.ask-actions button').evaluateAll((nodes) =>
      nodes
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.bottom > innerHeight ||
            r.top < 0 ||
            r.right > innerWidth ||
            !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
        })
        .map((el) => el.className),
    )
    assert.deepEqual(bad, [])
  }
  for (const [w, h, min] of [
    [680, 520, 200],
    [1180, 780, 400],
  ]) {
    await resize(w, h)
    await page.waitForFunction((w) => innerWidth === w, w)
    const log = await page.locator('.discussion-log').boundingBox()
    const composer = await page.locator('.ask-box').boundingBox()
    assert.ok(log.height >= min && log.y + log.height <= composer.y, JSON.stringify({ log, composer }))
    await checkVisible()
    console.log(
      w +
        ' × ' +
        h +
        ' history ' +
        Math.round(log.height) +
        ' px, composer ' +
        Math.round(composer.height) +
        ' px.',
    )
  }
  const appearance = page.getByLabel('Appearance', { exact: true })
  const disclosure = page.locator('.question-sources details')
  for (const theme of ['light', 'dark', 'light']) {
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await changePalette(page, theme, () => appearance.selectOption(theme))
    // Let the browser update a collapsed subtree only when it is revealed.
    const first = await disclosure.evaluate((el) => {
      el.querySelector('summary').click()
      const button = el.querySelector('button')
      return { color: getComputedStyle(button).color, transitions: button.getAnimations().length }
    })
    assert.deepEqual(first, { color: theme === 'light' ? 'rgb(23, 35, 60)' : 'rgb(240, 243, 251)', transitions: 0 })
    await disclosure.locator('summary').click()
  }
  assert.ok(
    await page.evaluate(() => {
      document.getSelection()?.removeAllRanges()
      return window.find('80,0.1000,1.05625', false, false, true)
    }),
    'Closed source text should remain available to native Find',
  )
  await page.evaluate(() => document.getSelection()?.removeAllRanges())
  await draft.focus()
  await resize(680, 520)
  await draft.dispatchEvent('compositionstart')
  await draft.press('Enter')
  await draft.dispatchEvent('compositionend')
  await draft.dispatchEvent('keydown', { key: 'Enter', repeat: true })
  await excerpt(page, 'Current source with a long title '.repeat(3), 'A')
  await excerpt(page, 'Last source with a long title '.repeat(3), 'B')
  const multiline = 'Which row?\n'.repeat(12)
  await draft.fill(multiline)
  await draft.press('Escape')
  assert.equal(await draft.inputValue(), multiline)
  assert.ok(await draft.evaluate((el) => el.scrollHeight > el.clientHeight))
  await checkVisible()
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await page.waitForFunction(() => matchMedia('(pointer:coarse)').matches)
  await checkVisible()
  await cdp.detach()
  assert.equal((await history(page, p.id)).length, 0)
  await draft.fill('')
  for (let i = 0; i < 3; i++) await page.locator('.attachments .remove-chip').first().click()
  assert.equal(await page.locator('.attachments').count(), 0)
  await quit()
  console.log(
    'Passed both history budgets, keyboard menus, local exchange, multiline input, long attachments, coarse input, composition and no implicit requests.',
  )
}

export async function compactPicker(launch, quit) {
  const { page } = await launch(true)
  const trigger = modelTrigger(page, 'Conversation model')
  const ask = box(page)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 680,
    height: 520,
    mobile: false,
    deviceScaleFactor: 1,
  })
  await ask.fill('Leave the destination unapproved')
  await button(page, 'Use Codex CLI').click()
  const popup = page.locator('.model-popup:not([inert])')
  const search = popup.getByRole('combobox', { name: 'Search models' })
  const checkBounds = async () => {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.transitionProperty)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    const anchor = await page.locator('.ask-actions .model-trigger').boundingBox()
    const b = await popup.boundingBox()
    assert.ok(b.x >= 9 && b.x + b.width <= 671 && b.y >= 9 && b.y + b.height <= 511, JSON.stringify(b))
    assert.ok(b.y + b.height <= anchor.y || b.y >= anchor.y + anchor.height, JSON.stringify({ b, anchor }))
  }
  await trigger.click()
  await search.waitFor()
  await checkBounds()
  await search.fill('Research Worker')
  const row = popup.locator('[data-model-id="ui-codex-worker"]')
  await row.waitFor()
  await page.screenshot({ path: '.ui-test/desktop-picker-compact.png' })
  await search.press('Enter')
  const high = popup.getByRole('radio', { name: 'High', exact: true })
  await high.click()
  await popup.getByRole('radio', { name: 'Priority' }).click()
  await checkBounds()
  await page.screenshot({ path: '.ui-test/desktop-picker-effort-small.png' })
  await button(popup, 'Back to models').press('Enter')
  await search.waitFor()
  assert.equal(await search.inputValue(), 'Research Worker')
  assert.equal(await row.getAttribute('data-current'), 'true')
  const keptFocus = await button(popup, 'Model options').evaluate(async (action) => {
    const panel = action.closest('.model-popup')
    action.click()
    await Promise.resolve()
    const done = panel.querySelector('.model-done')
    const entry = document.activeElement?.getAttribute('data-effort-level')
    done.focus()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return { entry, stayed: document.activeElement === done }
  })
  assert.deepEqual(keptFocus, { entry: 'High', stayed: true })
  assert.ok(await high.isChecked())
  await button(popup, 'Done').press('Enter')
  await popup.waitFor({ state: 'hidden' })
  assert.match(
    await trigger.getAttribute('aria-label'),
    /Conversation model · Research Worker · High effort · Priority/,
  )
  assert.match(
    await trigger.getAttribute('aria-description'),
    /Codex CLI · ui-codex-worker · High effort · Priority · This discussion/,
  )
  const send = button(page, 'Send')
  await page.locator('.ask-actions .primary:enabled').waitFor()
  const b = await send.boundingBox()
  await trigger.click()
  await search.waitFor()
  await checkBounds()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await popup.waitFor({ state: 'hidden' })
  assert.deepEqual(await projects(page), [])
  assert.equal(await ask.inputValue(), 'Leave the destination unapproved')
  await trigger.click()
  await button(popup, 'Codex CLI').click()
  await button(popup, 'Enter model ID').click()
  const id = 'review-' + 'X'.repeat(114)
  await field(popup, 'Model ID').fill(id)
  await button(popup, 'Use model').click()
  await button(popup, 'Done').click()
  await popup.waitFor({ state: 'hidden' })
  assert.ok((await trigger.getAttribute('aria-label')).includes(id))
  assert.ok(await send.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight))
  await ask.fill('')
  await cdp.detach()
  await quit()
  console.log(
    'Passed compact model search, anchored navigation, effort, priority, full names, manual IDs and no click-through to Send.',
  )
}

export async function connections(launch, quit) {
  const { page } = await launch(true)
  const press = (name) => button(page, name).click()
  const draft = box(page)
  await draft.fill('Which connection owns this role?')
  await press('Save locally')
  await page.locator('.turn').first().waitFor()
  const [project] = await projects(page)
  const snapshot = async () => (await invoke(page, 'open_project', { id: project.id })).document
  const original = await snapshot()
  const defaults = () => invoke(page, 'role_defaults', { id: project.id })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 680,
    height: 520,
    mobile: false,
    deviceScaleFactor: 1,
  })
  await draft.press('Control+,')
  const dialog = page.getByRole('dialog', { name: 'Provider settings' })
  await dialog.waitFor()
  for (const name of ['Codex CLI', 'Claude Code', 'Local model']) {
    const row = button(dialog, name)
    assert.equal(await row.innerText(), name)
    const description = await row.evaluate((el) => {
      const note = document.getElementById(el.getAttribute('aria-describedby'))
      const a = el.getBoundingClientRect()
      const b = note.getBoundingClientRect()
      const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
      return { text: note.innerText, inside: b.y > a.y && b.bottom <= a.bottom, hit: el.contains(hit) }
    })
    assert.ok(description.text && description.inside && description.hit, JSON.stringify(description))
  }
  await press('Local model')
  const port = field(dialog, 'Server port')
  await port.fill('65536')
  await dialog.getByText('Enter a port from 1 to 65535.').waitFor()
  assert.ok(await button(dialog, 'Save port').isDisabled())
  await press('Codex CLI')
  await press('Refresh providers')
  await page.getByText('Providers refreshed.').waitFor()
  assert.ok(await focused(button(dialog, 'Refresh providers')))
  await press('Local model')
  assert.equal(await port.inputValue(), '65536')
  const disclosure = dialog.locator('.role-defaults summary')
  for (const coarse of [false, true]) {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: coarse })
    await page.waitForFunction((coarse) => matchMedia('(pointer:coarse)').matches === coarse, coarse)
    await disclosure.scrollIntoViewIfNeeded()
    await target(disclosure, coarse ? 44 : 24)
  }
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await press('Codex CLI')
  await disclosure.press('Enter')
  const roles = dialog.getByLabel('Research role')
  await roles.selectOption('investigation')
  const scope = dialog.getByLabel('Default scope')
  const assign = async (id) => {
    await modelTrigger(dialog, 'Default model').click()
    const picker = dialog.locator('[data-model-picker-content]')
    await button(picker, 'Codex CLI').click()
    await picker.locator('[data-model-id="' + id + '"]').click()
    await button(picker, 'Done').click()
    await picker.waitFor({ state: 'hidden' })
  }
  await assign('ui-codex-worker')
  await page.getByText('Saved on this computer', { exact: true }).waitFor()
  assert.equal((await defaults()).personal.investigation, 'codex:ui-codex-worker')
  await scope.selectOption('project')
  await roles.selectOption('investigation')
  const inherited = page.getByText('Inherited · This computer · Investigation')
  await inherited.waitFor()
  await assign('ui-codex-planner')
  await page.getByText('Project override', { exact: true }).waitFor()
  assert.equal((await defaults()).project.investigation, 'codex:ui-codex-planner')
  await page.screenshot({ path: '.ui-test/desktop-role-override.png' })
  const bounds = await dialog.locator('.catalog-detail').evaluate((el) => ({
    width: el.clientWidth,
    scroll: el.scrollWidth,
    padding: parseInt(getComputedStyle(el).paddingInlineStart),
  }))
  assert.ok(bounds.scroll <= bounds.width && bounds.padding >= 16, JSON.stringify(bounds))
  await press('Reset default')
  await inherited.waitFor()
  assert.equal((await defaults()).project.investigation, undefined)
  await page.keyboard.press('Escape')
  await modelTrigger(page, 'Conversation model').waitFor()
  await page.getByText('· This computer · Investigation', { exact: true }).waitFor()
  assert.deepEqual(await snapshot(), original)
  assert.deepEqual(await history(page, project.id), [])
  await cdp.detach()
  await quit()
  console.log(
    'Passed provider labels, compact and coarse targets, invalid port, refresh focus, device and project overrides, reset, no project changes and no launches.',
  )
}
