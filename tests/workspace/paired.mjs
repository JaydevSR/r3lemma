import { modelTrigger } from '../model-picker.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { chooseModel, excerpt } from '../desktop-conversation.mjs'
import { drag } from '../desktop-experience.mjs'
import { paper } from '../pdf-fixture.mjs'
import { startPdf, dropPdf } from './reading.mjs'
import {
  action,
  addPaper,
  box,
  button,
  field,
  history,
  invoke,
  narrow,
  projectButton,
  projects,
  seed,
} from './controls.mjs'

const firstModel = 'ui-pair-a'
const secondModel = 'ui-pair-b'
const marker = 'FIRST-ONLY-4935'
const secondAnswer = 'Independent result from B'
const modal = (page) => page.getByRole('dialog', { name: 'Compare new answers' })
const results = (page) => page.getByRole('dialog', { name: 'Comparison results' })
const read = (bin, name) => readFile(path.join(bin, name), 'utf8')
const launches = async (bin) =>
  (
    await read(bin, 'calls.log').catch((e) => {
      if (e.code === 'ENOENT') return ''
      throw e
    })
  )
    .split(/\r?\n/)
    .filter(Boolean)

async function fixtures({ bin }) {
  await writeFile(
    path.join(bin, firstModel + '.json'),
    JSON.stringify({
      answer: marker,
      title: 'TITLE-FROM-FIRST',
      topic: 'TOPIC-FROM-FIRST',
      suggestions: [{ kind: 'remember', targetId: '', revision: '', quote: '', text: 'GUIDANCE-FROM-FIRST' }],
    }),
  )
  await writeFile(path.join(bin, secondModel + '.json'), JSON.stringify({ answer: secondAnswer }))
  return (await launches(bin)).length
}

async function simulate(page, trigger) {
  await modelTrigger(page, trigger).click()
  const picker = page.locator('[data-model-picker-content]')
  await button(picker, 'Simulation').click()
  await picker.locator('[data-model-id="Sim Analyst"]').click()
  if (await page.locator('.model-popup:not([inert])').count()) await button(picker, 'Done').click()
  await picker.waitFor({ state: 'hidden' })
}

async function prepare(page, model = secondModel, provider = 'Claude Code', menu = false) {
  if (menu) await action(page, 'compare new answers')
  else await composerAction(page, 'Compare new answers')
  const d = modal(page)
  await modelTrigger(d, 'Second answer model').waitFor()
  assert.match(await d.innerText(), /Up to two calls may be billed/)
  assert.match(await d.innerText(), /Challenge shares/)
  assert.equal(await button(d, 'Review first request').isEnabled(), false)
  await chooseModel(page, model, provider, undefined, 'Second answer model')
  await button(d, 'Review first request').click()
  await button(d, 'Approve first call').waitFor()
  assert.equal(await button(d, 'Approve second call').count(), 0)
  assert.equal(await button(d, 'Review second request').count(), 0)
  return d.locator('[aria-label="Exact request"]').textContent()
}

async function confirm(page, side) {
  const d = modal(page)
  const approve = button(d, 'Approve ' + side + ' call')
  await approve.waitFor()
  // Fire a duplicate synchronously, before WebView2 can see the new state.
  await approve.evaluate((b) => {
    b.click()
    b.click()
  })
}

async function reviewSecond(page) {
  const d = modal(page)
  await button(d, 'Review second request').waitFor()
  assert.match(await d.innerText(), /First answer saved/)
  assert.equal(await button(d, 'Approve second call').count(), 0)
  await button(d, 'Review second request').click()
  await button(d, 'Approve second call').waitFor()
  return d.locator('[aria-label="Exact request"]').textContent()
}

async function openDraft(page, text) {
  await box(page).fill(text)
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, firstModel)
}

export async function paired(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const p = await seed(app, 'Our earlier question', 'EARLIER REPLY TO PRESERVE')
  const { ref } = await addPaper(page, p)
  const base = await fixtures(app)
  const calls = async () => (await launches(bin)).slice(base)
  await box(page).fill('Are the bounds consistent?')
  await chooseModel(page, firstModel)
  await excerpt(page, 'Included excerpt', 'MEASURED-VAL-9')
  await composerAction(page, 'Add source')
  await field(page, 'Find source').fill(ref.title)
  await field(page, 'Find source').press('Enter')
  const input = await prepare(page, secondModel, 'Claude Code', true)
  const d = modal(page)
  assert.match(await d.innerText(), /2 sources · 1 earlier exchange ·/)
  for (const id of [firstModel, secondModel]) assert.ok((await d.innerText()).includes(id))
  for (const text of [
    'Our earlier question',
    'EARLIER REPLY TO PRESERVE',
    'MEASURED-VAL-9',
    ref.summary,
    'Are the bounds consistent?',
  ]) {
    assert.ok(input.includes(text), text)
  }
  assert.deepEqual(await calls(), [])
  await confirm(page, 'first')
  const readFirst = d.getByText('Read first answer', { exact: true })
  await readFirst.waitFor()
  assert.ok(!(await d.innerText()).includes(marker))
  await readFirst.click()
  assert.ok((await d.innerText()).includes(marker))
  const second = await reviewSecond(page)
  assert.match(await d.innerText(), /A second call may be billed/)
  assert.doesNotMatch(await d.textContent(), /FIRST-ONLY|FROM-FIRST/)
  assert.deepEqual(await calls(), [firstModel])
  assert.equal(second, input)
  assert.doesNotMatch(second, /FIRST-ONLY|FROM-FIRST/)
  const restore = await narrow(page)
  assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await confirm(page, 'second')
  const r = results(page)
  await r.getByText('Matching recorded inputs').waitFor()
  assert.deepEqual(await calls(), [firstModel, secondModel])
  assert.equal(await read(bin, firstModel + '.txt'), input)
  assert.equal(await read(bin, secondModel + '.txt'), input)
  const columns = r.locator('.answer-pair').first().locator('section')
  assert.equal(await columns.count(), 2)
  assert.match(await columns.nth(0).innerText(), new RegExp(marker))
  assert.match(await columns.nth(1).innerText(), new RegExp(secondAnswer))
  assert.match(await columns.nth(0).textContent(), /Usage unavailable/)
  assert.match(await columns.nth(1).textContent(), /231 input tokens · 46 output tokens/)
  await button(r, 'Hide destinations').click()
  assert.doesNotMatch(await r.textContent(), /ui-pair-[ab]|Claude Code|Codex CLI/)
  await button(r, 'Reveal destinations').click()
  await r.getByText('Exact recorded request · Matching').click()
  assert.ok(await r.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await button(r, 'Done').click()
  await restore()
  const runs = await history(page, p.id)
  assert.equal(runs.length, 3)
  const [b, a] = runs
  assert.deepEqual(a.chat.comparison, { firstRun: a.id, secondModel: 'claude:' + secondModel })
  assert.deepEqual(b.chat.comparison, a.chat.comparison)
  assert.deepEqual(a.chat.materials, b.chat.materials)
  assert.deepEqual(a.chat.history, [p.id])
  assert.deepEqual(b.chat.history, a.chat.history)
  assert.ok(a.chat.materials.some((m) => m.id === ref.id && !!m.revision))
  assert.equal(a.attempts[0].request.text, input)
  assert.equal(b.attempts[0].request.text, input)
  assert.equal((await invoke(page, 'open_project', { id: p.id })).journal.decisions.length, 0)
  assert.equal(await box(page).inputValue(), '')
  await quit()
  const again = (await launch()).page
  await projectButton(again, p).click()
  await button(again, 'View comparison').last().click()
  await results(again).getByText('Matching recorded inputs').waitFor()
  await button(results(again), 'Open original A').click()
  assert.equal(await again.locator('.sim-history select').first().inputValue(), a.id)
  await again.keyboard.press('Escape')
  assert.deepEqual(await calls(), [firstModel, secondModel])
  await quit()
  console.log(
    'Passed two independent provider approvals, byte-identical captured requests, separate usage, revisions, double-clicks, narrow view and saved comparison after restart.',
  )
}

export async function pairRecovery(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const base = await fixtures(app)
  const calls = async () => (await launches(bin)).slice(base)
  const question = 'Can either call be skipped?'
  await openDraft(page, question)
  await composerAction(page, 'Compare new answers')
  await simulate(page, 'Second answer model')
  await button(modal(page), 'Review first request').click()
  await button(modal(page), 'Approve first call').waitFor()
  assert.match(await modal(page).innerText(), /Only the first call may be billed/)
  await button(modal(page), 'Cancel comparison').click()
  await simulate(page, 'Conversation model')
  await composerAction(page, 'Compare new answers')
  await chooseModel(page, secondModel, 'Claude Code', undefined, 'Second answer model')
  await button(modal(page), 'Review first request').click()
  await button(modal(page), 'Approve first call').waitFor()
  assert.match(await modal(page).innerText(), /Only the second call may be billed/)
  await button(modal(page), 'Cancel comparison').click()
  await chooseModel(page, firstModel)
  await prepare(page)
  await button(modal(page), 'Cancel comparison').click()
  assert.equal(await box(page).inputValue(), question)
  assert.equal((await projects(page)).length, 0)
  assert.deepEqual(await calls(), [])
  await prepare(page)
  await confirm(page, 'first')
  await reviewSecond(page)
  await button(modal(page), 'Skip second call').click()
  await results(page)
    .getByText(/Second call not launched/)
    .waitFor()
  await results(page).getByText('Recorded request A').click()
  assert.ok((await results(page).innerText()).includes(question))
  assert.deepEqual(await calls(), [firstModel])
  await button(results(page), 'Done').click()
  const p = (await projects(page))[0]
  assert.equal((await history(page, p.id)).length, 1)
  await box(page).fill('Keep the original if the other destination fails')
  await prepare(page, 'malformed')
  await confirm(page, 'first')
  await reviewSecond(page)
  await confirm(page, 'second')
  const r = results(page)
  await r.getByText(/Only the first answer was saved/).waitFor()
  assert.match(await r.innerText(), /Failed/)
  assert.match(await r.innerText(), new RegExp(marker))
  assert.doesNotMatch(await r.textContent(), /private diagnostic/)
  await button(r, 'Done').click()
  assert.deepEqual(await calls(), [firstModel, firstModel, 'malformed'])
  assert.deepEqual(
    (await history(page, p.id)).map((x) => x.state),
    ['Failed', 'Completed', 'Completed'],
  )
  assert.equal(await button(page, 'Review retry').count(), 0)
  await box(page).fill('Cancel while waiting for the first answer')
  await chooseModel(page, 'ui-slow')
  await prepare(page)
  await confirm(page, 'first')
  await button(modal(page), 'Stop').waitFor()
  const deadline = Date.now() + 6000
  while ((await calls()).length < 4 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 25))
  await button(modal(page), 'Stop').click()
  await r.getByText(/Second call not launched/).waitFor()
  assert.match(await r.innerText(), /Stopped/)
  await button(r, 'Done').click()
  assert.deepEqual(await calls(), [firstModel, firstModel, 'malformed', 'ui-slow'])
  await box(page).fill('Restart after reviewing B')
  await chooseModel(page, firstModel)
  await prepare(page)
  await confirm(page, 'first')
  await reviewSecond(page)
  const before = await history(page, p.id)
  assert.equal(before.length, 5)
  await quit()
  const again = (await launch()).page
  await projectButton(again, p).click()
  await button(again, 'View comparison').last().click()
  await results(again)
    .getByText(/Second call not launched/)
    .waitFor()
  assert.match(await results(again).innerText(), new RegExp(marker))
  assert.equal(await button(again, 'Approve second call').count(), 0)
  assert.equal(await button(again, 'Review second request').count(), 0)
  assert.deepEqual(await history(again, p.id), before)
  assert.deepEqual(await calls(), [firstModel, firstModel, 'malformed', 'ui-slow', firstModel])
  await button(results(again), 'Done').click()
  await quit()
  console.log(
    'Passed cancel before A, skip B after review, failed B, stopped A, restart during B review, retained originals and no automatic replacement.',
  )
  // The documented offline path can exercise both approvals without a CLI.
  const { page: offline } = await launch(true, true)
  const beforeSimulation = await launches(bin)
  await box(offline).fill('Run an offline comparison')
  await simulate(offline, 'Conversation model')
  await composerAction(offline, 'Compare new answers')
  await simulate(offline, 'Second answer model')
  const dialog = modal(offline)
  await dialog.getByText(/same destination twice/).waitFor()
  assert.match(await dialog.innerText(), /Both answers are simulated locally/)
  assert.doesNotMatch(await dialog.innerText(), /may be billed/)
  await button(dialog, 'Review first request').click()
  await button(dialog, 'Approve first call').click()
  await button(dialog, 'Review second request').waitFor()
  assert.doesNotMatch(await dialog.innerText(), /may be billed/)
  await reviewSecond(offline)
  assert.match(await dialog.innerText(), /second answer is simulated locally/)
  assert.doesNotMatch(await dialog.innerText(), /may be billed/)
  await button(dialog, 'Approve second call').click()
  const saved = results(offline)
  await saved.getByText('Matching recorded inputs').waitFor()
  assert.equal(await saved.getByText(/Simulation only · No provider usage/).count(), 2)
  assert.deepEqual(await launches(bin), beforeSimulation)
  await button(saved, 'Done').click()
  await quit()
  console.log('Passed both approvals with the same simulation selected twice and zero provider calls.')
}

export async function pairChanges(launch, quit) {
  const app = await launch(true)
  const { page, bin, data } = app
  const p = await seed(app, 'Original evidence', 'THE WHOLE EXCHANGE MUST FIT ' + 'x'.repeat(1600))
  const base = await fixtures(app)
  const calls = async () => (await launches(bin)).slice(base)
  await box(page).fill('Keep the original exchanges intact')
  await chooseModel(page, firstModel)
  const limited = 'ui-pair-capacity'
  const flag = path.join(bin, 'pair-small-window')
  async function shrink() {
    await writeFile(flag, '')
    const providers = await invoke(page, 'refresh_providers')
    const found = providers.find((p) => p.provider === 'codex').models.find((m) => m.id === limited)
    assert.equal(found?.capacity, 5000)
  }
  async function restore() {
    await rm(flag, { force: true })
    await invoke(page, 'refresh_providers')
  }
  try {
    for (const beforeFirst of [true, false]) {
      const firstText = await prepare(page, limited, 'Codex CLI')
      assert.ok(firstText.includes('THE WHOLE EXCHANGE MUST FIT'))
      if (!beforeFirst) {
        await confirm(page, 'first')
        assert.equal(await reviewSecond(page), firstText)
      }
      await shrink()
      await confirm(page, beforeFirst ? 'first' : 'second')
      const target = beforeFirst ? modal(page) : results(page)
      await target.getByRole('alert').waitFor()
      assert.match(await target.innerText(), /2,?500 bytes/)
      assert.match(await target.innerText(), /new comparison/)
      assert.deepEqual(await calls(), beforeFirst ? [] : [firstModel])
      await button(target, beforeFirst ? 'Return to draft' : 'Done').click()
      await restore()
    }
  } finally {
    await rm(flag, { force: true })
  }
  assert.equal((await history(page, p.id)).length, 2)
  const file = path.join(data, 'independent.txt')
  await writeFile(file, 'THE ORIGINAL OBSERVATION')
  await box(page).fill('Check the attached data')
  for (const type of ['enter', 'drop']) await drag(page, type, [file], '.ask-box')
  await button(page, 'independent.txt').click()
  await button(page, 'Keep full text').click()
  await button(page, 'Attach selection').click()
  const original = await prepare(page)
  assert.ok(original.includes('THE ORIGINAL OBSERVATION'))
  await confirm(page, 'first')
  assert.equal(await reviewSecond(page), original)
  await writeFile(file, 'CHANGED OBSERVATION')
  await confirm(page, 'second')
  const r = results(page)
  await r.getByRole('alert').waitFor()
  assert.match(await r.innerText(), /selected file changed/)
  assert.match(await r.innerText(), /Second call not launched/)
  assert.match(await r.innerText(), new RegExp(marker))
  assert.deepEqual(await calls(), [firstModel, firstModel])
  await button(r, 'Done').click()
  assert.equal((await history(page, p.id)).length, 3)
  // An increase in capacity for B must not bring back history left out by A.
  try {
    await shrink()
    await writeFile(path.join(bin, limited + '.json'), JSON.stringify({ answer: 'Small destination' }))
    await box(page).fill('Use only the displayed context')
    await chooseModel(page, limited)
    const clipped = await prepare(page)
    assert.ok(!clipped.includes('THE WHOLE EXCHANGE MUST FIT'))
    await modal(page)
      .getByText(/Omitted material/)
      .waitFor()
    await confirm(page, 'first')
    assert.equal(await reviewSecond(page), clipped)
    await confirm(page, 'second')
    await r.getByText('Matching recorded inputs').waitFor()
    const [b, a] = await history(page, p.id)
    assert.ok(a.chat.omissions.some((row) => row.reason === 'doesNotFit'))
    assert.deepEqual(b.chat.omissions, a.chat.omissions)
    assert.deepEqual(await calls(), [firstModel, firstModel, limited, secondModel])
    await button(r, 'Done').click()
  } finally {
    await rm(flag, { force: true })
  }
  await quit()
  console.log(
    'Passed smaller capacity before A and B, refusal to drop earlier exchanges, edited file after second review and retention of A without replacement.',
  )
}

export async function pairInFlight(launch, quit) {
  const app = await launch(true)
  const { page, bin } = app
  const base = await fixtures(app)
  await openDraft(page, 'Review the second attempt while it is still running')
  await prepare(page, 'ui-slow')
  // Only an explicit activation of the approval button may launch A.
  await page.keyboard.press('Enter')
  assert.equal((await launches(bin)).length, base)
  await button(modal(page), 'Approve first call').press('Enter')
  const frozen = await reviewSecond(page)
  await page.keyboard.press('Escape')
  const resume = button(page, 'Resume comparison')
  await resume.waitFor()
  assert.equal((await launches(bin)).length, base + 1)
  await resume.press('Enter')
  await button(modal(page), 'Review second request').waitFor()
  assert.equal(await button(modal(page), 'Approve second call').count(), 0)
  assert.equal(await reviewSecond(page), frozen)
  await page.keyboard.press('Enter')
  assert.equal((await launches(bin)).length, base + 1)
  await button(modal(page), 'Approve second call').press('Enter')
  await button(modal(page), 'Close and keep running').click()
  await button(page, 'View comparison').first().click()
  const r = results(page)
  await r.getByText(/A call is still running/).waitFor()
  assert.match(await r.innerText(), /Waiting for a saved reply/)
  assert.doesNotMatch(await r.innerText(), /not launched/)
  await button(r, 'Done').click()
  await button(page, 'Stop').click()
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  await button(page, 'View comparison').last().click()
  await r.getByText(/Only the first answer was saved/).waitFor()
  assert.match(await r.innerText(), /Stopped/)
  assert.match(await r.innerText(), new RegExp(marker))
  assert.deepEqual((await launches(bin)).slice(base), [firstModel, 'ui-slow'])
  const p = (await projects(page))[0]
  assert.deepEqual(
    (await history(page, p.id)).map((x) => x.state),
    ['Stopped', 'Completed'],
  )
  await button(r, 'Done').click()
  await quit()
  console.log(
    'Passed keyboard approvals, pause and fresh re-review, no implicit Enter activation, close during B, live comparison state and stopped B with A intact.',
  )
}

export async function pairPassage(launch, quit) {
  const app = await launch(true)
  const { page, bin, data } = app
  const base = await fixtures(app)
  const file = path.join(data, 'private-paired.pdf')
  await writeFile(file, paper())
  await openDraft(page, 'Check this repeated passage independently')
  const attach = async () => {
    await startPdf(page)
    await dropPdf(page, file)
    const reader = page.locator('.pdf-reader')
    const area = field(reader, 'Extracted page text')
    await area.evaluate((el) => {
      const phrase = 'Repeat number.'
      const index = el.value.lastIndexOf(phrase)
      el.focus()
      el.setSelectionRange(index, index + phrase.length)
    })
    await button(reader, 'Review selected passage').click()
    await field(reader, 'Source name').fill('Review copy')
    assert.equal(await field(reader, 'Source name').inputValue(), 'Review copy')
    assert.equal(await field(reader, 'Passage text').inputValue(), 'Repeat number.')
    await reader.getByLabel('I checked the passage against this page').check()
    await button(reader, 'Add PDF excerpt').click()
    await page
      .locator('.rendered-request')
      .filter({ hasText: 'Reviewed extraction' })
      .waitFor({ state: 'attached' })
  }
  await attach()
  const original = await prepare(page)
  assert.match(original, /Review copy · locator \[PDF · Physical page 1 · Printed label iv/)
  assert.equal(original.split('Repeat number.').length, 2)
  assert.doesNotMatch(original, /private-paired|%PDF|RIGHT unrelated|LEFT observation/)
  await page.keyboard.press('Escape')
  // Cancelling before A must leave the draft and the reviewed grant usable.
  assert.equal(await prepare(page), original)
  await confirm(page, 'first')
  assert.equal(await reviewSecond(page), original)
  await confirm(page, 'second')
  const r = results(page)
  await r.getByText('Matching recorded inputs').waitFor()
  assert.equal(await read(bin, secondModel + '.txt'), original)
  await button(r, 'Done').click()
  await box(page).fill('Does a replacement between approvals prevent a second call?')
  await attach()
  await prepare(page)
  await confirm(page, 'first')
  await reviewSecond(page)
  await writeFile(file, paper({ count: 4 }))
  await confirm(page, 'second')
  await r.getByRole('alert').waitFor()
  assert.match(await r.innerText(), /PDF changed/)
  assert.match(await r.innerText(), /Second call not launched/)
  assert.deepEqual((await launches(bin)).slice(base), [firstModel, secondModel, firstModel])
  await button(r, 'Done').click()
  await quit()
  console.log(
    'Passed PDF review grants across cancellation, two approvals and changed-file rejection after the second preview.',
  )
}
