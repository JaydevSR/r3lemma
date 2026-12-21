import { modelTrigger } from './model-picker.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

// Only the four paired observations in experiments/finite-size/brief.md.
const observations = [
  'System size L, time step h, observable Q',
  '10, 0.1000, 1.10000',
  '20, 0.0500, 1.05000',
  '40, 0.0250, 1.02500',
  '80, 0.0125, 1.01250',
]
const title = 'Finite-size study proposal'
const question = 'Can system size alone explain the change in Q?'
const contribution = 'Identify what the paired observations support.'
const constraints = 'Propose one additional comparison. Do not run a simulation.'
const source = 'Original finite-size observations'
const privateTitle = 'Private working note'
const privateText = 'Do not share this speculative interpretation.'
const paired = 'Paired observations'
const comparison = 'Independent comparison'
const renamed = 'Separate the effect of system size'
const task = 'Compare two sizes at a fixed time step'
const instruction = 'Explain why these two sizes would be informative.'
const feedback = 'Keep the paired observations separate from proposed comparisons.'
const folder = (directory) => path.join(directory, 'assisted')

function controls(page) {
  const modal = page.locator('dialog[open]')
  const editor = modal.locator('.draft-editor')
  const button = (name, where = modal) => where.getByRole('button', { name, exact: true })
  const click = (name, where) => button(name, where).click()
  const text = (name, where = modal) => where.getByRole('textbox', { name, exact: true })
  const choose = (name) => modal.getByRole('combobox', { name, exact: true })
  const checkbox = (name) => modal.getByRole('checkbox', { name, exact: true })
  const section = (name) => click(name === paired ? name : name + ' 1 proposed task', editor)
  const calls = async (count) =>
    assert.equal(await modal.locator('[data-draft-calls]').getAttribute('data-draft-calls'), String(count))
  return { modal, editor, button, click, text, choose, checkbox, section, calls }
}

const list = (page) => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_projects'))

async function checkProject(page, directory) {
  await page.getByRole('heading', { name: question, exact: true }).waitFor()
  await page.getByRole('button', { name: 'Review batch · 0', exact: true }).waitFor()
  await page.locator('.node-main strong').filter({ hasText: renamed }).waitFor()
  const created = (await list(page)).filter((p) => p.folder === folder(directory))
  assert.equal(created.length, 1)
  const { project, runs } = await page.evaluate(async (id) => {
    const { invoke } = window.__TAURI_INTERNALS__
    return { project: await invoke('open_project', { id }), runs: await invoke('run_history', { id }) }
  }, created[0].id)
  assert.equal(project.revision, 1)
  assert.deepEqual(runs, [])
  const { items, links } = project.document
  for (const excluded of [privateTitle, privateText, '1.05625', '0.04375'])
    assert.ok(!JSON.stringify(project.document).includes(excluded), 'Unexpected material: ' + excluded)
  assert.ok(items.every((i) => i.kind !== 'Result'))
  const evidence = items.find((i) => i.kind === 'Reference' && i.title === source)
  assert.ok(evidence)
  for (const row of observations) assert.ok(evidence.summary.includes(row))
  const origin = items.find((i) => i.title === paired)
  assert.ok(origin.comments.some((c) => c.body === feedback && !c.resolved))
  assert.ok(links.some((l) => l.from === origin.id && l.to === evidence.id && l.label === 'Cites'))
  const branch = items.find((i) => i.title === renamed)
  assert.equal(branch.parentId, origin.id)
  const proposal = branch.tasks.find((t) => t.title === task)
  assert.ok(proposal)
  for (const t of items.flatMap((i) => i.tasks)) {
    assert.equal(t.selected, false)
    assert.equal(t.done, false)
    assert.equal(t.result, undefined)
  }
  const note = branch.comments.find((c) => c.body === instruction)
  assert.equal(note.kind, 'instruction')
  assert.equal(note.resolved, false)
  assert.equal(note.source.taskId, proposal.id)
}

export async function testDraft(page, directory) {
  const { modal, editor, button, click, text, choose, checkbox, section, calls } = controls(page)
  const original = await list(page)
  const skill = (await readFile('skills/initialize-research-project/SKILL.md', 'utf8'))
    .trim()
    .replaceAll('\r\n', '\n')
  await click('New project', page)
  await click('Assisted')
  await text('Project name').fill(title)
  await text('Research question').fill(question)
  await text('Desired contribution').fill(contribution)
  await text('Constraints').fill(constraints)
  await text('Project folder').fill(folder(directory))
  assert.equal(await modelTrigger(modal, 'Draft model').getAttribute('title'), 'Sim Initializer')

  let launched = 0
  async function generate(mode, withSource = true, regenerate = false) {
    await choose('Simulated response').selectOption(mode)
    await click('Preview request')
    const request = await text('Initialization request').inputValue()
    const [directions, material] = request.split('\n\n## Research brief\n')
    assert.equal(directions, skill)
    const brief = JSON.parse(material)
    const sources = []
    if (withSource) {
      const id = brief.sources[0].id
      assert.ok(id)
      sources.push({ id, title: source, kind: 'Reference', text: observations.join('\n') })
    }
    assert.deepEqual(brief, { title, question, contribution, constraints, sources })
    await calls(launched)
    await click(regenerate ? 'Regenerate draft' : 'Generate draft')
    launched++
  }

  // The brief alone is enough. Discarding an outline must preserve the brief.
  await generate('normal', false)
  await editor.waitFor()
  await click('Discard draft')
  assert.equal(await text('Research question').inputValue(), question)
  await calls(launched)
  assert.deepEqual(await list(page), original)

  await click('Add excerpt')
  await text('Excerpt 1 title').fill(source)
  await text('Excerpt 1 text').fill(observations.join('\n'))
  await choose('Excerpt 1 type').selectOption('Reference')
  await checkbox('Include excerpt 1').check()
  await checkbox('Keep excerpt 1 in project').check()
  await click('Add excerpt')
  await text('Excerpt 2 title').fill(privateTitle)
  await text('Excerpt 2 text').fill(privateText)
  assert.equal(await checkbox('Include excerpt 2').isChecked(), false)

  for (const [mode, error] of [
    ['cycle', /cycle/i],
    ['missing', /source/i],
    ['delayed', null],
  ]) {
    await generate(mode)
    if (error) await modal.getByRole('alert').filter({ hasText: error }).waitFor()
    else await click('Cancel generation')
    await button('Preview request').waitFor()
    assert.equal(await text('Excerpt 1 text').inputValue(), observations.join('\n'))
    assert.equal(await text('Excerpt 2 text').inputValue(), privateText)
    assert.equal(await editor.count(), 0)
    await calls(launched)
    assert.deepEqual(await list(page), original)
  }

  await generate('normal')
  await section(paired)
  const purpose = text('Purpose', editor)
  const originalPurpose = await purpose.inputValue()
  await purpose.fill('Temporary objective used to test undo')
  await click('Undo', editor)
  assert.equal(await purpose.inputValue(), originalPurpose)
  await click('Move section down', editor)
  assert.equal(await button('Move section down', editor).isDisabled(), true)
  await click('Undo', editor)
  assert.equal(await button('Move section down', editor).isEnabled(), true)
  assert.match(await text('Hypothesis', editor).inputValue(), /size and time step changed together/i)
  assert.ok(await checkbox('Link ' + source).isChecked())
  await text('Section comment', editor).fill(feedback)
  await section(comparison)
  assert.equal(await text('Task title', editor).inputValue(), task)
  await text('Section title', editor).fill(renamed)
  await choose('Parent section').selectOption({ label: paired })
  await text('Task comment', editor).fill(instruction)
  await section(paired)
  assert.ok(!(await choose('Parent section').locator('option').allTextContents()).includes(renamed))
  await section(renamed)
  await page.screenshot({ path: '.ui-test/desktop-draft.png' })
  const driver = await page.context().newCDPSession(page)
  await driver.send('Emulation.setDeviceMetricsOverride', {
    width: 680,
    height: 520,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await button('Back to outline').waitFor()
  assert.equal(await text('Task comment', editor).inputValue(), instruction)
  const footer = modal.locator('.setup-footer')
  const bounds = await footer.boundingBox()
  assert.ok(bounds.y + bounds.height <= 520)
  await click('Back to outline')
  assert.equal(await button(renamed + ' 1 proposed task', editor).getAttribute('aria-pressed'), 'true')
  await section(renamed)
  await text('Task comment', editor).focus()
  await page.keyboard.press('Escape')
  await button(renamed + ' 1 proposed task', editor).waitFor()
  assert.deepEqual(await footer.boundingBox(), bounds)
  await section(renamed)
  await driver.send('Emulation.clearDeviceMetricsOverride')
  await driver.detach()
  assert.equal(await text('Task comment', editor).inputValue(), instruction)
  await click('Discard draft')
  await click('Keep editing')
  assert.equal(await text('Task comment', editor).inputValue(), instruction)
  await calls(launched)
  await click('Back to brief')
  await generate('normal', true, true)
  await section(comparison)
  const versions = choose('Draft version')
  assert.equal(await versions.locator('option').count(), 2)
  assert.equal(await versions.inputValue(), '1')
  await click('Remove section', editor)
  assert.equal(await editor.getByRole('button', { name: /^Independent comparison/ }).count(), 0)
  await versions.selectOption('0')
  assert.equal(await button(renamed + ' 1 proposed task', editor).getAttribute('aria-pressed'), 'true')
  await section(renamed)
  assert.equal(await text('Task comment', editor).inputValue(), instruction)
  assert.equal(await choose('Parent section').inputValue(), 'observations')

  // Approval fails against a missing directory. Fix it and submit twice.
  await click('Review installation')
  const reviewed = checkbox('I reviewed the outline and which sources will be saved')
  await reviewed.check()
  const directoryField = text('Project folder')
  await directoryField.fill(folder(directory) + '-other')
  assert.equal(await reviewed.isChecked(), false)
  assert.equal(await button('Approve project').isDisabled(), true)
  await directoryField.fill(folder(directory))
  await reviewed.check()
  await click('Approve project')
  await modal.getByRole('alert').waitFor()
  assert.deepEqual(await list(page), original)
  await click('Back to draft')
  assert.equal(await text('Task comment', editor).inputValue(), instruction)
  await click('Review installation')
  await reviewed.check()
  await calls(launched)
  await mkdir(folder(directory))
  await button('Approve project').evaluate((approve) => {
    approve.click()
    approve.click()
  })
  await modal.waitFor({ state: 'hidden' })
  const projects = await list(page)
  assert.equal(projects.length, original.length + 1)
  assert.deepEqual(
    projects.filter((p) => p.folder !== folder(directory)),
    original,
  )
  await checkProject(page, directory)
  console.log('Verified private excerpts, invalid drafts, cancellation, alternatives and a single approval.')
}

export async function checkDraftReopened(page, directory) {
  await page
    .locator('.project-list .project')
    .filter({ hasText: folder(directory) })
    .click()
  await checkProject(page, directory)
  const inspector = page.locator('.ins-modal')
  await page.locator('.node-main').filter({ hasText: renamed }).click()
  await inspector.getByRole('button', { name: task, exact: true }).waitFor()
  await inspector.getByRole('button', { name: 'Comments', exact: true }).click()
  await inspector.locator('.ins-comment').filter({ hasText: instruction }).waitFor()
  await inspector.getByRole('button', { name: 'Close node', exact: true }).click()
  console.log('Verified the approved tree, task annotation, linked source and empty queue after restart.')
}
