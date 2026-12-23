import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { composerAction } from '../composer-actions.mjs'
import { closeReview, excerpt } from '../desktop-conversation.mjs'
import { box, button, field, history, invoke, seed, table } from './controls.mjs'

export async function fileEvidence(launch, quit) {
  const app = await launch(true)
  const { page, bin, data } = app
  const input = path.join(data, 'runs.csv')
  await writeFile(input, table)
  await composerAction(page, 'Attach files or conversation')
  await page.getByText('Enter a file or folder path').click()
  await field(page, 'Local path').fill(input)
  await button(page, 'Inspect selection').click()
  await button(page, 'runs.csv').click()
  await page.getByRole('checkbox', { name: /Check for file changes/ }).check()
  await button(page, 'Keep full text').click()
  await button(page, 'Attach selection').click()
  const project = await seed(app, 'How did size affect Q?', 'Increasing size lowered Q.')
  const dialog = page.getByRole('dialog', { name: 'Use in draft' })
  const turn = (index) => page.locator('.discussion-log .turn').nth(index)
  async function keep(index) {
    await button(turn(index), 'Use in draft').click()
    if (!index) assert.ok(await dialog.getByRole('checkbox', { name: /Check for file changes/ }).isChecked())
    if (index === 1) await dialog.getByText(/Saved Data ·/).waitFor()
    await button(dialog, 'Save with this source').click()
    await button(turn(index), 'Kept in Manuscript').waitFor()
  }
  await keep(0)
  await box(page).fill('What about time step?')
  await button(page, '1 omitted').click()
  await page.getByText('Earlier source · runs.csv').waitFor()
  await closeReview(page)
  await turn(0).locator('.question-sources summary').first().click()
  await button(turn(0), 'Include in follow-up').click()
  async function send(index, answer) {
    await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer }))
    await page.locator('.ask-actions button.primary:enabled').waitFor()
    await button(page, 'Send').click()
    await turn(index).locator('.answer').waitFor()
    await keep(index)
  }
  await send(1, 'Halving the step also lowered Q.')
  assert.deepEqual((await history(page, project.id))[0].chat.omissions, [])
  await excerpt(page, 'Independent data', 'Target = 0')
  await box(page).fill('What was the target?')
  await send(2, 'The target was zero.')
  const { document } = await invoke(page, 'open_project', { id: project.id })
  const sources = document.items.filter((item) => item.kind === 'Data')
  assert.equal(sources.length, 2)
  assert.match(sources.find((item) => item.title === 'runs.csv').versions[0].path, /^attached\//)
  await button(turn(2), 'Correct a value').click()
  assert.equal(await field(page, 'Corrected text').inputValue(), 'Target = 0')
  await page.keyboard.press('Escape')
  await writeFile(input, table.replace('80,0.1000,1.05625', '80,0.1000,1.06000'))
  await button(page, 'Review inbox').click()
  const inbox = page.getByRole('dialog', { name: 'Review inbox' })
  await button(inbox, 'Check files').click()
  await inbox.locator('[data-concern]').filter({ hasText: 'runs.csv' }).first().click()
  const targets = inbox.getByRole('combobox', { name: 'Review target' }).locator('option')
  await targets.nth(1).waitFor({ state: 'attached' })
  assert.equal(await targets.count(), 2)
  await page.keyboard.press('Escape')
  await turn(0).getByText(/Evidence needs review/).waitFor()
  await turn(1).getByText(/Evidence needs review/).waitFor()
  await turn(2).getByText(/Confirmed evidence/).waitFor()
  await turn(0).locator('section.kept .answer-actions button').filter({ hasText: 'runs.csv' }).click()
  const inspector = page.locator('.ins-modal')
  const versions = inspector.getByRole('region', { name: 'File versions' })
  await button(versions, 'Stop checking this file').click()
  await versions.locator('.iv-state').filter({ hasText: 'Unverified' }).waitFor()
  // Only substitute the file picker result. The desktop still reconnects and checks the file.
  await page.evaluate((file) => {
    const normal = window.fetch
    window.fetch = async (...args) => {
      if (decodeURIComponent(String(args[0])).endsWith('/plugin:dialog|open')) {
        window.fetch = normal
        return new Response(JSON.stringify(file), {
          headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' },
        })
      }
      return normal(...args)
    }
  }, input)
  await button(versions, 'Reconnect file').click()
  await versions.locator('.iv-state').filter({ hasText: 'Changed since recorded' }).waitFor()
  await button(inspector, 'Close node').click()
  await turn(0).getByText(/Evidence needs review/).waitFor()
  await quit()
  console.log('Passed file checks, omitted attachments, follow-up reuse and direct source corrections.')
}
