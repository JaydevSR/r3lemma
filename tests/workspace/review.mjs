import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chooseModel, excerpt } from '../desktop-conversation.mjs'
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
  seed,
  action,
} from './controls.mjs'

export async function evidence(launch, quit) {
  const app = await launch(true)
  const { page } = app
  await button(page, 'Add excerpt').click()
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

export async function comparison(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app, 'Use the same inputs', 'Unique first response')
  const reply = async (answer, alone) => {
    await box(page).fill('Use the same inputs')
    const request = page.locator('.request-details')
    if (!(await request.evaluate((el) => el.open))) await request.locator(':scope > summary').click()
    await page.getByRole('checkbox', { name: 'Question alone' }).setChecked(alone)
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
  await dialog.getByRole('combobox', { name: 'Target 3' }).selectOption('temporary-passage')
  await button(dialog, 'Move down').first().click()
  await button(dialog, 'Move up').nth(1).click()
  await button(dialog, 'Save checklist').click()
  await button(dialog, 'Duplicate checklist').click()
  assert.equal(await field(dialog, 'Checklist name').inputValue(), 'Revisit measurements copy')
  await button(dialog, 'Cancel edits').click()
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
  await button(item, 'Present').click()
  const view = page.getByRole('dialog', { name: 'Finding presentation' })
  await view.waitFor()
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
  assert.doesNotMatch(
    await view.evaluate((el) => el.outerHTML),
    /PRIVATE_|<b>literal|ui-presentation|workspace-/,
  )
  const client = await page.context().newCDPSession(page)
  const { nodes } = await client.send('Accessibility.getFullAXTree')
  const accessible = nodes
    .filter((n) => !n.ignored)
    .map((n) => n.name?.value || '')
    .join(' ')
  await client.detach()
  assert.match(accessible, /PUBLIC_CLAIM/)
  assert.doesNotMatch(
    accessible,
    /PRIVATE_|Provider settings|Workspace|Conversation|Completed|ui-presentation/,
  )
  assert.equal(await page.locator('dialog[open]').count(), 1)
  await exit.click()
  await view.waitFor({ state: 'hidden' })
  await button(item, 'Close node').click()
  await button(page, 'Conversation').click()
  assert.equal(await box(page).inputValue(), 'PRIVATE_DRAFT')
  await box(page).fill('')
  await quit()
  console.log(
    'Passed single-finding presentation, inert markup, focus and accessibility isolation through a live fixture completion.',
  )
}
