import assert from 'node:assert/strict'

const original = 'At h = 0.1, increasing L from 10 to 80 lowered Q by 0.04375.'
const quote = 'At L = 80, reducing h from 0.1 to 0.0125 also lowered Q by 0.04375.'
const motivation = 'Separate the two experimental effects before interpreting their sizes.'
const guidance = 'Keep five decimal places for these differences.'
const task = 'Write a sentence for the results section'
const revisedTask = 'Summarize the two controlled comparisons'
const child = 'Endpoint checks'
let revision

function controls(page) {
  const inspector = page.locator('.ins-modal')
  const button = (name, scope = inspector) => scope.getByRole('button', { name, exact: true })
  const field = (name) => inspector.getByRole('textbox', { name, exact: true })
  const selected = page.locator('.node-main[aria-current="true"] strong')
  const section = (id) => page.locator(`[data-section-id="${id}"] .node-main`)
  const saved = () => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
  const press = (key) => page.keyboard.press(key)
  async function save(name = 'Save changes') {
    await button(name).click()
    await saved()
  }
  async function note(text, information = false) {
    if (information) await button('Information').click()
    await inspector.locator('textarea[name=comment]').fill(text)
    await save(information ? 'Save to guidance' : 'Add instruction')
  }
  return { inspector, button, field, selected, section, saved, press, save, note }
}

export async function testTree(page) {
  const { inspector, button, field, selected, section, saved, press, save, note } = controls(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const map = page.locator('.tree-map')
  await map.focus()
  await press('Home')
  assert.equal(await selected.innerText(), 'Finite-size effects')
  assert.equal(
    await page.locator('.tree-space').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  const root = await section('root').boundingBox()
  assert.ok(root.y < (await section('results').boundingBox()).y)
  const { x, y } = await map.boundingBox()
  await page.mouse.move(x + 12, y + 12)
  await page.mouse.down()
  await page.mouse.move(x + 42, y + 32, { steps: 3 })
  await page.mouse.up()
  assert.ok((await section('root').boundingBox()).x > root.x)
  await map.getByTitle('Collapse Results', { exact: true }).click()
  await section('effects').waitFor({ state: 'detached' })
  await map.getByTitle('Expand Results', { exact: true }).click()
  await section('effects').waitFor()
  const scale = () => map.locator('.scale').innerText()
  const start = await scale()
  await map.getByTitle('Zoom in (+)').click()
  assert.notEqual(await scale(), start)
  await map.getByTitle('Fit tree (0)').click()
  await map.focus()
  await press('Home')
  await press('Enter')
  await button('Edit node').click()
  assert.equal(await inspector.locator('select[name=parent]').count(), 0)
  await press('Escape')
  await press('Escape')

  for (const [key, title] of [
    ['ArrowDown', 'Study design'],
    ['ArrowRight', 'Results'],
    ['ArrowDown', 'Sources of variation'],
  ]) {
    await press(key)
    await selected.filter({ hasText: title }).waitFor()
  }
  await press('Enter')
  await button('Verify the two differences').click()
  await press('Escape')
  await inspector.locator('.ins-task-main:focus').waitFor()
  assert.equal(
    await button('Verify the two differences').evaluate((el) => document.activeElement === el),
    true,
  )
  await press('Escape')
  await inspector.waitFor({ state: 'hidden' })
  await page.locator('.tree-map:focus').waitFor()
  assert.equal(await selected.innerText(), 'Sources of variation')

  await press('Enter')
  await button('Comment on Current understanding · line 2').click()
  await note('Limit this sentence to the measured endpoints.')
  await button('Add comment').click()
  await note(guidance, true)
  await button('Edit node').click()
  await field('Motivation').fill(motivation)
  await press('ArrowRight')
  assert.equal(await selected.innerText(), 'Sources of variation')
  assert.equal(await inspector.getAttribute('data-unsaved'), 'true')
  await field('Current understanding').fill(
    'Compare endpoints only.\nThe first contrast changes L.\n' + quote,
  )
  await save()
  await inspector
    .locator('.ins-has-comments[aria-label="Comment on Current understanding · line 3"]')
    .waitFor()
  await button('Comments').click()
  const annotated = inspector.locator('.ins-comment').filter({ hasText: quote })
  await annotated.getByText(/Now line 3/).waitFor()
  revision = await annotated.locator('time').getAttribute('datetime')
  assert.ok(revision)
  await button('Resolve', annotated).click()
  await saved()
  await button('Reopen', annotated).click()
  await saved()
  await button('Overview').click()

  // Two identical lines after a rename must not claim the same instruction.
  await button(task).click()
  await button('Edit task').click()
  await field('Details').fill('Check size.\nCheck time step.')
  await save('Save task')
  await button('Comment on Task · ' + task + ' · Details · line 2').click()
  await note('Specify the time step.')
  await button('Edit task').click()
  await field('Task title').fill(revisedTask)
  await save('Save task')
  await inspector.locator('.ins-task-details .ins-has-comments').waitFor()
  await button('Edit task').click()
  await field('Details').fill('Check time step.\nCheck time step.')
  await save('Save task')
  assert.equal(await inspector.locator('.ins-task-details .ins-has-comments').count(), 0)
  await press('Escape')

  await button('Add subsection').click()
  const dialog = page.locator('dialog[open]')
  await dialog.locator('input[name=title]').fill('Checks')
  await button('Create section', dialog).click()
  await saved()
  await inspector.getByRole('heading', { name: 'Checks', exact: true }).waitFor()
  await button('Edit node').click()
  await field('Title').fill(child)
  await save()
  await button('Close node').click()
  await inspector.getByRole('heading', { name: 'Sources of variation' }).waitFor()
  await button('Edit node').click()
  const parent = inspector.getByLabel('Parent section')
  assert.ok(!(await parent.locator('option').allTextContents()).includes(child))
  assert.equal(await parent.locator('option[value=effects]').count(), 0)
  await parent.selectOption('manuscript')
  await save()
  await button('Edit node').click()
  await inspector.getByLabel('Position').selectOption('discussion')
  await save()
  await button('Close node').click()
  await inspector.waitFor({ state: 'hidden' })
  assert.equal(await selected.innerText(), 'Sources of variation')
  await press('ArrowRight')
  assert.equal(await selected.innerText(), 'Discussion')
  await press('ArrowLeft')
  await press('ArrowDown')
  assert.equal(await selected.innerText(), child)
  await press('ArrowUp')
  await press('ArrowUp')
  assert.equal(await selected.innerText(), 'Manuscript')
  await press('Home')
  await page.emulateMedia({ reducedMotion: null })
}

export async function checkTreeReopened(page) {
  const { inspector, button, selected, section, press } = controls(page)
  await section('effects').click()
  await inspector.locator('.ins-path').filter({ hasText: 'Finite-size effects › Manuscript' }).waitFor()
  await inspector.getByText(motivation, { exact: true }).waitFor()
  assert.equal(await inspector.getByText(guidance, { exact: true }).count(), 1)
  await button(revisedTask).waitFor()
  await button('Comments').click()
  const annotated = inspector.locator('.ins-comment').filter({ hasText: quote })
  assert.equal(await annotated.locator('time').getAttribute('datetime'), revision)
  await button('Resolve', annotated).waitFor()
  await inspector
    .locator('.ins-comment')
    .filter({ hasText: task })
    .getByText(/Needs review/)
    .waitFor()
  await button('Connections').click()
  for (const title of [child, 'Simulation table', 'Difference calculation', 'Both inputs affect Q'])
    await inspector.getByText(title, { exact: true }).waitFor()
  await button('History').click()
  const history = await inspector.locator('.ins-scroll').innerText()
  assert.ok(history.includes(original))
  assert.ok(history.includes('Previous title — ' + task))
  assert.ok(history.includes('from Results'))
  await button('Close node').click()
  await inspector.waitFor({ state: 'hidden' })
  await press('ArrowLeft')
  assert.equal(await selected.innerText(), 'Figures')
  await press('ArrowRight')
  await press('ArrowRight')
  assert.equal(await selected.innerText(), 'Discussion')
  await press('Home')
}
