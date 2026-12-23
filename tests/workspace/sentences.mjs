import assert from 'node:assert/strict'
import { excerpt } from '../desktop-conversation.mjs'
import { button, field, invoke, seed, table } from './controls.mjs'

export async function sentenceReview(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const first = 'Increasing size lowered Q by 0.04375.'
  const second = 'Halving the step also lowered Q by 0.04375.'
  const revised = 'Increasing size lowered Q by 0.04000.'
  const other = 'Halving the step lowered Q by 0.04750.'
  await excerpt(page, 'Measurements', table)
  const project = await seed(app, 'How did Q change?', first + ' ' + second)
  const snapshot = () => invoke(page, 'open_project', { id: project.id })
  for (const sentence of [first, second]) {
    await button(page, 'Use in draft').click()
    await field(page, 'Wording').fill(sentence)
    await button(page, 'Save with this source').click()
    await page.getByRole('dialog', { name: 'Use in draft' }).waitFor({ state: 'hidden' })
  }
  assert.equal((await snapshot()).document.items.filter((i) => i.kind === 'Data').length, 1)
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  const target = inbox.getByRole('combobox', { name: 'Review target' })
  const choice = inbox.getByRole('combobox', { name: 'Decision', exact: true })
  async function correct(text) {
    await button(page, 'Correct a value').first().click()
    await field(page, 'Corrected text').fill(text)
    await button(page, 'Confirm correction').click()
    await button(page, 'Review this change').click()
    await inbox.getByText('1 open concern', { exact: true }).waitFor()
    await target.waitFor()
    assert.equal(await target.locator('option').count(), 2)
  }
  async function select(sentence) {
    const option = target.locator('option').filter({ hasText: sentence })
    await target.selectOption({ value: await option.getAttribute('value') })
    await inbox.locator('.affected-passage blockquote').first().filter({ hasText: sentence }).waitFor()
  }
  async function decide(action) {
    await choice.selectOption(action)
    await field(inbox, action === 'Needs revision' ? 'Proposed change' : 'Reason').fill('Compare endpoints.')
    await button(inbox, 'Record decision').click()
    await inbox.getByText('Decision recorded.', { exact: true }).waitFor()
  }
  async function edit(text) {
    await button(inbox.locator('.review-path'), 'Manuscript').click()
    const inspector = page.locator('.ins-modal')
    await button(inspector, 'Edit node').click()
    await field(inspector, 'Current understanding').fill(text)
    await button(inspector, 'Save changes').click()
    await page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
    await button(inspector, 'Close node').click()
    await target.waitFor()
  }
  await correct(table.replace('80,0.1000,1.05625', '80,0.1000,1.06000'))
  for (const text of [first, second]) {
    await select(text)
    await decide('Needs revision')
  }
  await edit(revised + '\n\n' + second)
  await select(second)
  assert.ok(!(await choice.locator('option').allTextContents()).includes('Confirm correction'))
  await select(revised)
  await decide('Confirm correction')
  await inbox.getByText('1 awaiting a decision', { exact: true }).waitFor()
  await edit(revised + '\n\n' + other)
  await select(other)
  await decide('Confirm correction')
  await button(inbox, 'Sign off').click()
  await inbox.getByText('All concerns signed off.', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await correct(table)
  await inbox.getByText('2 awaiting a decision', { exact: true }).waitFor()
  await select(revised)
  await select(other)
  await page.keyboard.press('Escape')
  await quit()
  console.log('Passed independent passage edits, sign-off and source reversal for two sentences in one section.')
}
