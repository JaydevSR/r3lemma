import { watchPresentation, finishPresentation } from './presentation.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chooseModel, excerpt, editContext, closeReview } from '../desktop-conversation.mjs'
import {
  button,
  field,
  invoke,
  history,
  box,
  focused,
  narrow,
  table,
  projectButton,
  projects,
  seed,
  action,
} from './controls.mjs'

export async function evidence(launch, quit) {
  const app = await launch(true)
  const { page } = app
  await composerAction(page, 'Add excerpt')
  await field(page, 'Excerpt name').fill('Six rows')
  await field(page, 'Text').fill(table)
  await field(page, 'Location (optional)').fill('Table 1')
  await button(page, 'Keep excerpt').click()
  const p = await seed(app, 'Is the measurement unchanged?', 'Two rows have the same Q.')
  await button(page, 'Use in draft').click()
  await button(page, 'Save with this source').click()
  const correct = async (text) => {
    await button(page, 'Correct a value').click()
    await field(page, 'Corrected text').fill(text)
    await button(page, 'Confirm correction').click()
    await button(page, 'Review this change').waitFor()
  }
  const corrected = table.slice(0, -7) + '1.06000'
  await correct(corrected)
  const snapshot = () => invoke(page, 'open_project', { id: p.id })
  const baseline = await snapshot()
  await button(page, 'Review this change').click()
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  await inbox.getByText('Compare revisions', { exact: true }).click()
  const diff = inbox.locator('.evidence-diff').first()
  await diff.locator('.changed-lines').first().waitFor()
  assert.deepEqual(await diff.locator('.changed-lines').allTextContents(), [
    '80,0.1000,1.05625',
    '80,0.1000,1.06000',
  ])
  assert.match(await diff.innerText(), /10,0.0125,1.05625/)
  assert.match(await diff.innerText(), /Removed · Table line 7/)
  assert.match(await diff.innerText(), /Inserted · Table line 7/)
  await button(diff, 'Stage objection · current').press('Enter')
  const objection = page.getByRole('dialog', { name: 'Review proposed objection' })
  assert.match(await field(objection, 'Evidence').inputValue(), /Six rows[\s\S]*80,0.1000,1.06000/)
  await field(objection, 'Objection').fill('No longer a tie')
  await button(objection, 'Close objection').click()
  await page.keyboard.press('Escape')
  assert.deepEqual(await snapshot(), baseline)
  await button(page, 'More').click()
  await button(page, 'Promote to finding').click()
  const review = page.locator('.result-evidence')
  await review.getByText('Compare inputs', { exact: true }).click()
  await review.getByText('Original answer and request').click()
  assert.ok((await review.innerText()).includes(table))
  await page.keyboard.press('Escape')
  await correct(corrected.replace('1.10000', '1.20000').replace('1.06000', '1.07000'))
  await page.getByText('Recorded and current input', { exact: true }).click()
  const changes = page.locator('.conversation-changes .evidence-diff')
  await button(changes, 'Next change').press('Enter')
  assert.match(await changes.innerText(), /1.07000/)
  await button(changes, 'Prepare follow-up · recorded').click()
  await page.locator('.rendered-request').filter({ hasText: 'Compared input' }).waitFor({ state: 'attached' })
  assert.equal((await history(page, p.id)).length, 1)
  await button(page, 'Remove Compared input').click()
  await box(page).fill('')
  await quit()
  console.log(
    'Passed final-row evidence diff, untouched neighbor, objection cancel, original request, next change, staged follow-up and no extra launch.',
  )
}

export async function recheckEvidence(launch, quit) {
  const app = await launch(true)
  const { page } = app
  await excerpt(page, 'Measurements Ω', table)
  const p = await seed(app, 'Can size alone explain the effect?', 'The decreases are identical.')
  const press = (name) => button(page, name).click()
  await press('Use in draft')
  await press('Save with this source')
  await press('Correct a value')
  const proposed = table.replace('80,0.1000,1.05625', '80,0.1000,1.06000')
  const corrected = field(page, 'Corrected text')
  await corrected.fill(proposed)
  const modal = page.getByRole('dialog', { name: 'Correct a value' })
  const values = modal.locator('.record-values')
  assert.equal(await values.locator('del').textContent(), '1.05625')
  assert.equal(await values.locator('ins').textContent(), '1.06000')
  await modal.getByText('Check both differences').press('Enter')
  assert.deepEqual(await modal.locator('.evidence-arithmetic code').allTextContents(), [
    '1.10000 − 1.06000 = 0.04000',
    '1.06000 − 1.01250 = 0.04750',
  ])
  await modal.getByText(/Inspect all 6 records/).click()
  const records = modal.locator('.evidence-records')
  assert.equal(await records.locator('td[data-marked=true]').count(), 1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  for (const number of [5, 6]) {
    const indicator = await button(records, 'Inspect record ' + number).evaluate(async (el) => {
      el.click()
      await Promise.resolve()
      const rule = el.closest('.evidence-records').querySelector('.record-rule')
      const effects = rule.getAnimations()
      return effects.map((effect) => effect.effect.getTiming().duration)
    })
    assert.deepEqual(indicator, [260])
  }
  await button(records, 'Inspect record 6').press('ArrowUp')
  await page.keyboard.press('Enter')
  await records.getByText(/Record 5 · Line 6/).waitFor()
  assert.match(await records.innerText(), /Unchanged/)
  assert.equal(await records.locator('.record-rule').evaluate((el) => el.getAnimations().length), 0)
  assert.equal(await corrected.inputValue(), proposed)
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  await button(records, 'Inspect record 6').click()
  assert.equal(await records.locator('.record-rule').evaluate((el) => el.getAnimations().length), 0)
  assert.match(await records.innerText(), /Record 5 has the same recorded Q/)
  assert.deepEqual(
    await values
      .locator('del, ins')
      .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).textDecorationLine)),
    ['line-through', 'underline'],
  )
  const restore = await narrow(page)
  await corrected.fill('μ'.repeat(2400) + '\t+1.23e-17\n' + proposed)
  await modal
    .getByText(/1\.23e-17/)
    .first()
    .waitFor()
  assert.ok(await modal.locator('.material-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await corrected.fill(proposed)
  await press('Confirm correction')
  await restore()
  await page.emulateMedia({ forcedColors: null, reducedMotion: null })
  await button(page, 'Review this change').waitFor()
  await press('More')
  await press('Promote to finding')
  const panel = page.locator('.result-evidence')
  await panel.getByText('Compare inputs', { exact: true }).click()
  await panel.getByText(/Inspect all 6 records/).click()
  const row = button(panel, 'Inspect record 6')
  await row.click()
  const snapshot = () => invoke(page, 'open_project', { id: p.id })
  async function changeExternal(text) {
    const { id, document, revision } = await snapshot()
    const source = document.items.find((i) => i.kind === 'Data')
    source.summary = text
    return invoke(page, 'save_document', { id, document, revision })
  }
  const fresh = await changeExternal(proposed.replace('1.06000', '1.07000').replace('1.10000', '1.20000'))
  await page.evaluate(() => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      const result = normal(...args)
      if (String(args[0]).endsWith('/compare_evidence')) {
        window.fetch = normal
        await new Promise((resolve) => (window.releaseComparison = resolve))
      }
      return result
    }
  })
  const promote = button(panel, 'Promote earlier answer')
  await promote.click()
  await panel.getByText('Checking recorded evidence…').waitFor()
  assert.ok(await promote.isDisabled())
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(() => window.releaseComparison !== undefined)
  await page.evaluate(() => window.releaseComparison())
  await panel.locator('.record-values ins').filter({ hasText: '1.07000' }).waitFor()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  assert.match(await panel.innerText(), /Change 2 of 2/)
  assert.ok(await focused(panel.locator('.record-change')))
  assert.ok(
    await panel.locator('.record-change').evaluate((el) => {
      const row = el.getBoundingClientRect(),
        scroll = el.closest('.dialog-content').getBoundingClientRect()
      return row.top >= scroll.top - 1 && row.bottom <= scroll.bottom + 1
    }),
  )
  assert.deepEqual(await snapshot(), fresh)
  const restored = await changeExternal(table)
  await button(panel, 'Check again').press('Enter')
  await page.getByText('No differences in the recorded inputs on this check.').waitFor()
  assert.equal(await panel.count(), 0)
  assert.deepEqual(await snapshot(), restored)
  assert.equal((await history(page, p.id)).length, 1)
  await page.keyboard.press('Escape')
  await quit()
  console.log(
    'Passed duplicate records, exact paired decimals, forced colors, long lines, stale promotion, disabled recheck, retained selection and restored input.',
  )
}

export async function comparison(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app, 'Use the same inputs', 'Unique first response')
  const reply = async (answer, alone) => {
    await box(page).fill('Use the same inputs')
    await editContext(page)
    await page.getByRole('checkbox', { name: 'Question alone' }).setChecked(alone)
    await closeReview(page)
    await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer }))
    await button(page, 'Send').click()
    await page
      .locator('.answer')
      .getByText(answer, { exact: true })
      .or(page.locator('.answer').filter({ hasText: answer }))
      .first()
      .waitFor()
  }
  await reply('Unique second response', true)
  await reply('History aware response', false)
  const before = await history(page, p.id)
  assert.equal(before.length, 3)
  await action(page, 'compare saved answers')
  const dialog = page.locator('.compare-answers')
  await dialog.getByText('Matching recorded inputs').waitFor()
  const right = dialog.getByRole('combobox', { name: 'Answer B' })
  await button(dialog, 'Hide destinations').click()
  assert.doesNotMatch(await dialog.textContent(), /ui-ask/)
  assert.equal(
    await dialog
      .locator('.answer-pair')
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
    2,
  )
  const restore = await narrow(page)
  assert.equal(
    await dialog
      .locator('.answer-pair')
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
    1,
  )
  await right.selectOption({ index: 3 })
  await dialog.getByText('Different inputs').waitFor()
  await dialog.getByText(/history includes the other turn/).waitFor()
  await dialog.getByText('History in order · Different').waitFor()
  await button(dialog, 'Reveal destinations').click()
  assert.match(await dialog.textContent(), /ui-ask/)
  const target = await right.inputValue()
  await button(dialog, 'Open original B').click()
  assert.equal(await page.locator('.sim-history select').first().inputValue(), target)
  await page.keyboard.press('Escape')
  await restore()
  assert.deepEqual(await history(page, p.id), before)
  await quit()
  console.log(
    'Passed same input, different history, A/B concealment, stacked layout, original run target and unchanged launch history.',
  )
}

export async function comparisonReading(launch, quit) {
  const { page } = await launch(true)
  const replies = ['α', 'β'].map((prefix) =>
    Array.from(
      { length: 34 },
      (_, i) =>
        prefix +
        ' Test ' +
        i +
        '. Move to the next data point without adjusting the input size. The original observation was 1.05625.',
    ).join('\n\n'),
  )
  for (const [i, reply] of replies.entries()) {
    await box(page).fill('Which input changes? ' + (i + 1))
    await composerAction(page, 'Paste answer')
    await field(page, 'External answer').fill(reply)
    await button(page, 'Save exchange').click()
    await page.locator('.answer').nth(i).waitFor()
  }
  const [project] = await projects(page)
  const snapshot = () => invoke(page, 'open_project', { id: project.id })
  const before = await snapshot()
  await action(page, 'compare saved answers')
  const view = page.locator('.compare-answers')
  await view.getByText('Inputs unverifiable').waitFor()
  assert.equal(await view.getByText('External answer', { exact: true }).count(), 2)
  assert.equal(await view.locator('time').count(), 2)
  const columns = view.locator('.compared-text')
  assert.deepEqual(await columns.allTextContents(), replies)
  const markers = [replies[0].indexOf('α Test 8.'), replies[1].indexOf('β Test 22.')]
  const position = (align = false) =>
    columns.evaluateAll(
      (els, { markers, align }) =>
        els.map((el, i) => {
          const range = document.createRange()
          range.setStart(el.firstChild, markers[i])
          range.collapse(true)
          const y = () => range.getBoundingClientRect().top - el.getBoundingClientRect().top
          if (align) el.scrollTop += y() - 6
          return y()
        }),
      { markers, align },
    )
  const checkLines = async () => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        ),
    )
    const lines = await position()
    assert.ok(
      lines.every((y) => Math.abs(y - 6) < 2),
      'Comparison moved a line to ' + lines,
    )
    assert.deepEqual(await columns.allTextContents(), replies)
    assert.equal(await view.locator('.material-scroll').evaluate((el) => el.scrollWidth - el.clientWidth), 0)
  }
  await position(true)
  await checkLines()
  const restore = await narrow(page)
  await checkLines()
  await button(view, 'Answer B').press('Enter')
  assert.equal(await view.locator('[data-compare=B] select').evaluate((el) => el === document.activeElement), true)
  await button(view, 'Compare inputs').press('Enter')
  assert.equal(await view.locator('[data-compare=inputs] h3').evaluate((el) => el === document.activeElement), true)
  await button(view, 'Answer A').press('Enter')
  await restore()
  await checkLines()
  await button(view, 'Done').press('Enter')
  assert.deepEqual(await snapshot(), before)
  assert.deepEqual(await history(page, project.id), [])
  await quit()
  console.log(
    'Passed external comparison identity, separate Unicode reading anchors through reflow, keyboard routes, byte-exact replies and no calls.',
  )
}

export async function checklist(launch, quit) {
  const app = await launch(true)
  const { page } = app
  await excerpt(page, 'Measurements', table)
  const p = await seed(app, 'Review records', 'The readings are equal')
  const id = p.id
  await button(page, 'Use in draft').click()
  await button(page, 'Save with this source').click()
  await button(page, 'Correct a value').click()
  await field(page, 'Corrected text').fill(table.slice(0, -7) + '1.06000')
  await button(page, 'Confirm correction').click()
  await button(page, 'Review this change').waitFor()
  const snapshot = await invoke(page, 'open_project', { id })
  const { document, revision } = snapshot
  document.items.push({
    ...document.items[0],
    id: 'temporary-passage',
    kind: 'Note',
    title: 'Affected passage',
    tasks: [],
    comments: [],
    history: [],
  })
  const base = await invoke(page, 'save_document', { id, document, revision })
  await page.keyboard.press('Control+n')
  await projectButton(page, p).click()
  await page.locator('.answer').first().waitFor()
  await action(page, 'review checklists')
  const dialog = page.getByRole('dialog', { name: 'Review checklists' })
  await button(dialog, 'New checklist').click()
  await field(dialog, 'Checklist name').fill('Revisit measurements')
  const restoreChecklistSize = await narrow(page)
  const checkFrame = async () => {
    const measures = await dialog.evaluate((root) => {
      const hit = Array.from(root.querySelectorAll('.checklist select,.checklist input')).map(
        (el) => el.getBoundingClientRect().height,
      )
      return [
        Math.min(...hit),
        root.querySelector('.checklist-actions').getBoundingClientRect().bottom,
        innerHeight,
        root.scrollWidth - root.clientWidth,
      ]
    })
    assert.ok(measures[0] >= 32 && measures[1] <= measures[2] && measures[3] === 0, JSON.stringify(measures))
  }
  await checkFrame()
  await page.keyboard.press('Escape')
  await button(page.getByRole('dialog', { name: 'Discard checklist edits?' }), 'Keep editing').press('Enter')
  assert.equal(await field(dialog, 'Checklist name').inputValue(), 'Revisit measurements')
  await dialog.getByRole('combobox', { name: 'Target 3' }).selectOption('temporary-passage')
  await button(dialog, 'Move down').first().click()
  await button(dialog, 'Move up').nth(1).click()
  await button(dialog, 'Save checklist').click()
  await checkFrame()
  await button(dialog, 'Duplicate checklist').click()
  assert.equal(await field(dialog, 'Checklist name').inputValue(), 'Revisit measurements copy')
  await button(dialog, 'Cancel edits').click()
  await restoreChecklistSize()
  await button(dialog, 'Open step').click()
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  await button(inbox, 'Check files').waitFor()
  assert.ok(await focused(button(inbox, 'Check files')))
  await page.keyboard.press('Escape')
  await button(dialog, 'Mark step complete').click()
  await button(dialog, 'Open step').click()
  await inbox.locator('.changed-lines').first().waitFor()
  await page.keyboard.press('Escape')
  await button(dialog, 'Mark step complete').click()
  await dialog.getByRole('button', { name: /Open Challenge ·/ }).click()
  await button(dialog, 'Skip step').click()
  await dialog.getByText(/2 completed · 1 skipped · 1 remaining/).waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual(await invoke(page, 'open_project', { id }), base)
  await quit()

  const { page: q } = await launch()
  const before = await invoke(q, 'open_project', { id })
  const source = before.document.items.find((i) => i.title === 'Measurements')
  assert.ok(source)
  source.summary += ' Additional change'
  before.document.items = before.document.items.filter((i) => i.id !== 'temporary-passage')
  const after = await invoke(q, 'save_document', { id, document: before.document, revision: before.revision })
  await projectButton(q, p).click()
  await q.locator('.answer').first().waitFor()
  await action(q, 'review checklists')
  const reopened = q.getByRole('dialog', { name: 'Review checklists' })
  await reopened.getByText(/Step 2 of 4 · 1 completed · 1 skipped · 2 remaining/).waitFor()
  await reopened.getByText(/Compare revisions · Stale/).waitFor()
  await reopened.getByText(/Inspect affected passage · Target missing/).waitFor()
  await button(reopened, 'Mark step complete').click()
  await button(reopened, 'Edit checklist').click()
  await reopened.getByRole('combobox', { name: 'Target 3' }).selectOption(after.document.items[0].id)
  await button(reopened, 'Save checklist').click()
  await button(reopened, 'Mark step complete').click()
  await button(reopened, 'Finish checklist').click()
  await reopened.getByText(/^Finished ·/).waitFor()
  await q.keyboard.press('Escape')
  assert.deepEqual(await invoke(q, 'open_project', { id }), after)
  assert.equal((await history(q, id)).length, 1)
  await quit()
  console.log(
    'Passed checklist editing, guided steps, skip, interruption, stale and missing target replacement, finish with no scientific writes or extra calls.',
  )
}

export async function presentation(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app, 'PRIVATE_WORKSPACE', 'PRIVATE_ANSWER')
  const notifications = await page.evaluate(() => {
    window.notices = []
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class {
        static permission = 'granted'
        static async requestPermission() {
          return 'granted'
        }
        constructor(title, options) {
          window.notices.push([title, options.body])
        }
        close() {}
      },
    })
    return isSecureContext
  })
  await action(page, 'work alerts')
  await page.getByLabel('Alert events').selectOption('all')
  if (notifications) await page.getByLabel('Desktop notifications').check()
  await page.keyboard.press('Escape')
  const id = p.id
  const snapshot = await invoke(page, 'open_project', { id })
  snapshot.document.items.push({
    id: 'present',
    kind: 'Result',
    status: 'In review',
    title: 'One selected finding',
    summary: 'PUBLIC_CLAIM <b>literal</b>',
    objective: '',
    guidance: 'PRIVATE_GUIDANCE',
    tasks: [],
    comments: [],
    history: [],
    updated: new Date().toISOString(),
  })
  await invoke(page, 'save_document', { id, document: snapshot.document, revision: snapshot.revision })
  await page.keyboard.press('Control+n')
  await projectButton(page, p).click()
  await page.locator('.answer').first().waitFor()
  if (await button(page, 'Use Codex CLI').isVisible()) await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-presentation')
  await writeFile(path.join(bin, 'ui-presentation.json'), JSON.stringify({ answer: 'PRIVATE_COMPLETION' }))
  await box(page).fill('PRIVATE_PENDING')
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  await box(page).fill('PRIVATE_DRAFT')
  await button(page, 'Knowledge graph').click()
  await button(page, 'Fit graph').click()
  await page.locator('.kg-point[data-id="present"]').click()
  const item = page.locator('.ins-modal')
  await item.getByText('Export offline review', { exact: true }).click()
  assert.equal(await button(item, 'Present').count(), 0)
  await button(item, 'Preview HTML').click()
  await watchPresentation(button(item, 'Present'))
  await button(item, 'Present').click()
  const view = page.getByRole('dialog', { name: 'Finding presentation' })
  await view.locator('article').waitFor()
  const exit = button(view, 'Exit presentation')
  assert.ok(await focused(exit))
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+n')
  await page.keyboard.press('Control+Shift+n')
  await page.keyboard.press('Tab')
  assert.ok(await view.locator('article').evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Tab')
  assert.ok(await focused(exit))
  await writeFile(path.join(bin, 'presentation-release'), '')
  await page.waitForFunction(() => document.querySelector('.work-status strong')?.textContent === 'Completed')
  assert.equal((await history(page, id)).length, 2)
  const contents = await page.locator('body').innerText()
  assert.match(contents, /PUBLIC_CLAIM <b>literal<\/b>/)
  assert.doesNotMatch(contents, /PRIVATE_|Provider settings|Workspace|Conversation|Completed/)
  assert.doesNotMatch(await view.evaluate((el) => el.outerHTML), /PRIVATE_|<b>literal|ui-presentation|workspace-/)
  const client = await page.context().newCDPSession(page)
  const { nodes } = await client.send('Accessibility.getFullAXTree')
  const accessible = nodes
    .filter((n) => !n.ignored)
    .map((n) => n.name?.value || '')
    .join(' ')
  await client.detach()
  assert.match(accessible, /PUBLIC_CLAIM/)
  assert.doesNotMatch(accessible, /PRIVATE_|Provider settings|Workspace|Conversation|Completed|ui-presentation/)
  assert.equal(await page.locator('dialog[open]').count(), 1)
  const frames = await finishPresentation(page)
  assert.deepEqual(await page.evaluate(() => window.notices), [])
  assert.equal(await page.locator('[data-run-alert]').textContent(), '')
  await exit.click()
  await view.waitFor({ state: 'hidden' })
  assert.ok(await item.evaluate((el) => el.contains(document.activeElement)))
  await button(item, 'Close node').click()
  await button(page, 'Conversation').click()
  assert.equal(await box(page).inputValue(), 'PRIVATE_DRAFT')
  await box(page).fill('')
  await quit()
  console.log(
    'Passed single-finding presentation, inert markup, focus and accessibility isolation through a live fixture completion over ' +
      frames +
      ' private frames.',
  )
}
