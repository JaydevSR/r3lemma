import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { addPaper, box, button, field, history, invoke, projectButton, projects, seed } from './controls.mjs'

export async function deletion(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const project = await seed(app, 'A private discussion')
  const { ref } = await addPaper(page, project)
  const snapshot = () => invoke(page, 'open_project', { id: project.id })
  const dialog = page.locator('dialog[open]')
  await page.keyboard.press('Control+k')
  await field(dialog, 'Find in project').fill(ref.title)
  await dialog.locator('.project-hits button').filter({ hasText: ref.title }).click()
  await button(page, 'Delete item').click()
  await button(dialog, 'Cancel').click()
  assert.ok((await snapshot()).document.items.some((i) => i.id === ref.id))
  await button(page, 'Delete item').click()
  await button(dialog, 'Delete item').click()
  await dialog.waitFor({ state: 'detached' })
  assert.ok(!(await snapshot()).document.items.some((i) => i.id === ref.id))

  await box(page).fill('Unsent private text')
  await button(page, 'Delete discussion').click()
  await button(dialog, 'Delete discussion').click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal((await snapshot()).journal.turns.length, 0)
  assert.equal((await history(page, project.id)).length, 0)
  assert.equal(await page.locator('.draft-status').count(), 0)

  const notes = path.join(project.folder, 'notes.txt')
  await writeFile(notes, 'Other files must survive')
  await projectButton(page, project).locator('..').getByRole('button', { name: /Organize/ }).click()
  await button(dialog, 'Delete project…').click()
  const submit = button(dialog, 'Delete project')
  await submit.waitFor()
  assert.ok(await submit.isDisabled())
  await field(dialog, 'Type DELETE to confirm').fill('DELETE')
  await submit.click()
  await projectButton(page, project).waitFor({ state: 'detached' })
  assert.deepEqual(await projects(page), [])
  assert.equal(await readFile(notes, 'utf8'), 'Other files must survive')
  await assert.rejects(readFile(path.join(project.folder, 'project.sqlite3')), { code: 'ENOENT' })
  await quit()
  console.log('Passed item cancellation, discussion deletion, draft cleanup and project deletion with file retention.')
}
