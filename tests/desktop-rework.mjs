import assert from 'node:assert/strict'

// Rework the pilot's “Initial data” section with simulated replies only.
const summary =
  'Every doubling of L coincided with halving h. The effect of one could not be separated from the other.'
const objective = 'What could the original runs establish?'
const editable = [
  ['Current understanding', 'State that the inputs were confounded in these runs.'],
  ['Objective', 'Phrase the objective as a question about confounding.'],
]
const locked = 'Set the status to In review.'
const edit = 'Researcher wording kept during a delayed rework.'
const scoped = ['Initial data', 'Study design', summary, locked]
const unrelated = [
  'The pilots tested opposite corners',
  'The comparison says nothing about a universal equality',
  'Prepare a concise abstract',
]
const done = { Completed: 2, Failed: 1, 'Needs review': 1, '1 call': 4 }
const approved = []

function controls(page) {
  const inspector = page.locator('.ins-modal')
  const button = (name, scope = inspector) => scope.getByRole('button', { name, exact: true })
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const escape = () => page.keyboard.press('Escape')
  const revised = inspector.locator('.ins-line span').filter({ hasText: 'Simulated revision: ' })
  async function open() {
    await page.locator('[data-section-id="original"] .node-main').click()
    await inspector.getByRole('heading', { name: 'Initial data' }).waitFor()
  }
  async function close() {
    await button('Close node').click()
    await inspector.waitFor({ state: 'hidden' })
  }
  async function tab(name) {
    await button(name).click()
    return inspector.locator('.ins-scroll').innerText()
  }
  async function runs(expected) {
    await button('Run history').click()
    const dialog = page.getByRole('dialog', { name: 'Run history' })
    await dialog.locator('.sim-progress strong:not([data-state="Working"])').waitFor({ timeout: 20000 })
    const chooser = dialog.getByRole('combobox', { name: 'Simulation', exact: true })
    const n = expected['1 call']
    await chooser
      .locator('option')
      .nth(n - 1)
      .waitFor({ state: 'attached' })
    assert.equal(await chooser.locator('option').count(), n)
    const counts = { '1 call': n }
    for (let i = 0; i < n; i++) {
      await chooser.selectOption({ index: i })
      const state = await dialog.locator('.sim-progress strong').innerText()
      counts[state] = (counts[state] ?? 0) + 1
      await dialog.getByText('1 call', { exact: true }).waitFor()
      const request = await dialog.getByLabel('Recorded request').inputValue()
      assert.equal(request, approved[i])
      for (const str of scoped) assert.ok(request.includes(str), 'Missing ' + str + ' in ' + request)
      for (const str of unrelated) assert.ok(!request.includes(str))
      if (state === 'Needs review') {
        await dialog.getByText('Unapplied suggestion').waitFor()
        await dialog.locator('pre').filter({ hasText: 'Simulated revision' }).waitFor()
      }
    }
    assert.deepEqual(counts, expected)
    await escape()
    await dialog.waitFor({ state: 'hidden' })
  }
  async function rework(scenario) {
    await button('Rework').click()
    const dialog = page.getByRole('dialog', { name: 'Preview rework' })
    await dialog.waitFor()
    await dialog.getByRole('combobox', { name: 'Simulated response', exact: true }).selectOption(scenario)
    await dialog.getByRole('button', { name: /^(Save preview|Refresh saved preview)$/ }).click()
    await dialog.getByText(/Preview saved/).waitFor()
    await dialog.locator('.work-stale').waitFor({ state: 'detached' })
    approved.unshift(
      await dialog.getByRole('textbox', { name: 'Rework instructions', exact: true }).inputValue(),
    )
    await button('Run rework', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await inspector.waitFor()
  }
  async function states(resolved, open) {
    await tab('Comments')
    for (const [body, name] of [...resolved.map((b) => [b, 'Reopen']), ...open.map((b) => [b, 'Resolve'])])
      await button(name, inspector.locator('.ins-comment').filter({ hasText: body })).waitFor()
    await button('Overview').click()
  }
  return {
    inspector,
    button,
    saved,
    escape,
    revised,
    open,
    close,
    tab,
    runs,
    rework,
    states,
  }
}

export async function testRework(page) {
  const { inspector, button, saved, escape, revised, open, close, tab, runs, rework, states } = controls(page)
  const requests = []
  const watch = (request) => {
    if (
      /^https?:/.test(request.url()) &&
      !['tauri.localhost', 'ipc.localhost'].includes(new URL(request.url()).hostname)
    )
      requests.push(request.url())
  }
  page.on('request', watch)
  await open()
  for (const [anchor, body] of [...editable, ['Status', locked]]) {
    await button('Comment on ' + anchor).click()
    await inspector.locator('textarea[name=comment]').fill(body)
    await button('Add instruction').click()
    await saved()
  }
  if (await inspector.locator('.ins-pane:not([inert])').count()) await escape()
  await inspector.locator('.ins-pane[inert]').waitFor({ state: 'attached' })

  // The preview shows the scoped request. Closing it launches nothing.
  await button('Rework').click()
  const preview = page.getByRole('dialog', { name: 'Preview rework' })
  const text = await preview.getByRole('textbox', { name: 'Rework instructions', exact: true }).inputValue()
  for (const str of [...scoped, ...editable.map(([, b]) => b), objective])
    assert.ok(text.includes(str), 'Missing “' + str + '” in ' + text)
  for (const str of unrelated) assert.ok(!text.includes(str), 'Unexpected “' + str + '” in ' + text)
  assert.deepEqual(
    await preview
      .getByRole('combobox', { name: 'Simulated response' })
      .locator('option')
      .evaluateAll((list) => list.map((o) => o.value)),
    ['normal', 'partial', 'noop', 'malformed', 'delayed'],
  )
  await escape()
  await preview.waitFor({ state: 'hidden' })

  // Partial: one instruction revised and resolved, the rest stay open.
  await rework('partial')
  await runs({ Completed: 1, '1 call': 1 })
  await revised.first().waitFor()
  assert.equal(await revised.count(), 1)
  assert.match(await tab('History'), /Previous (understanding|objective) — /)
  await button('Overview').click()
  await button('Rework').click()
  await escape()
  await runs({ Completed: 1, '1 call': 1 })

  // Malformed: rejected, nothing applied.
  await rework('malformed')
  await runs({ Completed: 1, Failed: 1, '1 call': 2 })
  assert.equal(await revised.count(), 1)

  // Delayed: the researcher's newer edit wins and the reply waits for review.
  await rework('delayed')
  await button('Edit node').click()
  await inspector.getByRole('textbox', { name: 'Guidance', exact: true }).fill(edit)
  await button('Save changes').click()
  await saved()
  await runs({ Completed: 1, Failed: 1, 'Needs review': 1, '1 call': 3 })
  await inspector.getByText(edit, { exact: true }).waitFor()
  assert.equal(await revised.count(), 1)

  // Normal: the remaining editable instruction is applied. Status stays with the researcher.
  await rework('normal')
  await runs(done)
  await inspector.getByText(edit, { exact: true }).waitFor()
  assert.equal(await revised.count(), 2)
  await states(
    editable.map(([, b]) => b),
    [locked],
  )
  await checkHistory(tab)
  await button('Overview').click()
  await page.screenshot({ path: '.ui-test/desktop-rework.png' })
  await close()
  page.off('request', watch)
  assert.deepEqual(requests, [])
}

async function checkHistory(tab) {
  const history = await tab('History')
  for (const str of ['Previous understanding — ' + summary, 'Previous objective — ' + objective])
    assert.ok(history.includes(str), 'Missing “' + str + '” in ' + history)
}

export async function checkReworkReopened(page) {
  const { inspector, button, revised, open, close, tab, runs, states } = controls(page)
  await open()
  await runs(done)
  await inspector.getByText(edit, { exact: true }).waitFor()
  await revised.nth(1).waitFor()
  assert.equal(await revised.count(), 2)
  await states(
    editable.map(([, b]) => b),
    [locked],
  )
  await checkHistory(tab)
  await button('Overview').click()
  await close()
}
