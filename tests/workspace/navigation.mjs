import { modelTrigger } from '../model-picker.mjs'
import { composerAction } from '../composer-actions.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { native } from '../desktop-experience.mjs'
import { chooseModel } from '../desktop-conversation.mjs'
import {
  button,
  field,
  invoke,
  projects,
  history,
  box,
  focused,
  narrow,
  table,
  projectButton,
  selectedRow,
  seed,
  action,
} from './controls.mjs'

async function protectLiveAnswer({ page, pid }) {
  const question = box(page)
  const press = (key) => page.keyboard.press(key)
  await question.fill('Inspect the repeated measurement')
  await button(page, 'Use Codex CLI').click()
  await chooseModel(page, 'ui-slow')
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  const [project] = await projects(page)
  const search = field(page, 'Find in project')
  const bar = native(pid, 'bar').items
  for (const [section, labels] of [
    [1, ['Park or restore a draft', 'Research prompts']],
    [2, ['Project usage', 'Review checklists', 'Compare saved answers']],
    [3, ['Projects and layout', 'Display presets', 'Work alerts']],
  ]) {
    for (const label of labels)
      assert.equal(bar[section].children.filter((item) => item.title.startsWith(label)).length, 1, label)
  }
  const menu = bar[1].children.findIndex((item) => item.title.startsWith('Find in project'))
  assert.ok(menu >= 0)
  const nativeFind = () => native(pid, 'command', 1, menu)
  await question.focus()
  await press('Control+k')
  await search.waitFor()
  await page.keyboard.down('Escape')
  await search.waitFor({ state: 'hidden' })
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  assert.ok(await focused(question))
  await question.evaluate((el) => {
    const escape = (options) =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      )
    escape({ repeat: true })
    el.addEventListener('keydown', (e) => e.preventDefault(), { once: true })
    escape({})
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    escape({ isComposing: true })
    escape({})
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  nativeFind()
  await search.waitFor()
  await press('Escape')
  await composerAction(page, 'Add excerpt')
  const name = field(page, 'Excerpt name')
  await name.fill('Test')
  await name.press('End')
  await name.pressSequentially('123')
  await press('Control+z')
  assert.equal(await name.inputValue(), 'Test')
  await name.evaluate((el) => el.setSelectionRange(1, 3))
  await press('Control+k')
  nativeFind()
  assert.equal(await page.locator('dialog[open]').count(), 1)
  assert.deepEqual(await name.evaluate((el) => [el.selectionStart, el.selectionEnd]), [1, 3])
  await name.fill('')
  await press('Escape')
  await name.waitFor({ state: 'hidden' })
  await modelTrigger(page, 'Conversation model').click()
  await page.locator('[data-model-picker-content]').waitFor()
  await press('Control+k')
  nativeFind()
  assert.ok(!(await search.isVisible()))
  await press('Escape')
  const wide = await narrow(page)
  await button(page, 'Show projects').click()
  await press('Control+k')
  nativeFind()
  assert.ok(!(await search.isVisible()))
  await press('Escape')
  await page.locator('.show-projects:focus').waitFor()
  await question.focus()
  await press('Control+k')
  await search.waitFor()
  await press('Escape')
  assert.equal((await history(page, project.id))[0].state, 'Working')
  await question.press('Escape')
  await page.locator('.attempt[data-state="Stopped"]').waitFor()
  assert.deepEqual(
    (await history(page, project.id)).map((r) => [r.state, r.calls]),
    [['Stopped', 1]],
  )
  await wide()
  console.log('Passed native and DOM shortcut ownership during a live run at both window sizes.')
}

async function exactQuote({ page, bin, data }) {
  await chooseModel(page, 'ui-ask')
  await writeFile(path.join(bin, 'ui-ask.json'), JSON.stringify({ answer: table }))
  await box(page).fill('Which repeated value?')
  await button(page, 'Send').click()
  await page.locator('.answer').waitFor()
  const [project] = await projects(page)
  await button(page, 'More').click()
  await button(page, 'Select answer text').click()
  const original = field(page, 'Original answer')
  await field(page, 'Selected passage').fill('1.05625')
  await button(page, 'Use selected text').click()
  await page.getByText(/occurs more than once/).waitFor()
  await original.focus()
  await original.press('Control+End')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowLeft')
  assert.deepEqual(
    await original.evaluate((el) => [el.selectionStart, el.selectionEnd, el.value.length]),
    [106, 113, 113],
  )
  assert.equal(await field(page, 'Selected passage').inputValue(), '1.05625')
  await page.getByText(/occurs more than once/).waitFor({ state: 'hidden', timeout: 1200 })
  await button(page, 'Use selected text').click()
  await button(page, 'Explore').click()
  await box(page).fill('Last row branch')
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Last row branch').waitFor()
  const snapshot = await invoke(page, 'open_project', { id: project.id })
  const branch = snapshot.journal.threads.at(-1)
  assert.equal(branch.fork.anchor.start, 106)
  assert.equal(branch.fork.anchor.run, snapshot.journal.turns[1].runs[0])
  await button(page, '← Return to parent').click()
  await selectedRow(page)
  const turn = page.locator('.turn').last()
  await button(turn, 'More').click()
  await button(turn, 'What if?').click()
  await field(page, 'Temporary assumption').fill('Uncertain label')
  await button(page, 'Open side question').click()
  await button(page, 'Discard side question').click()
  await selectedRow(page)
  const folder = path.join(data, 'restored'),
    source = path.join(data, 'backup')
  await mkdir(folder)
  await mkdir(source)
  await invoke(page, 'backup_project', { id: project.id, folder: source })
  const copy = await invoke(page, 'restore_project', { source, folder })
  assert.deepEqual(copy.journal, snapshot.journal)
  const dest = path.join(data, 'clean.json')
  await invoke(page, 'export_project', { id: project.id, destination: dest })
  assert.doesNotMatch(await readFile(dest, 'utf8'), /Last row branch|"anchor"/)
  assert.equal((await history(page, project.id)).length, 2)
  return { project, copy, branch }
}

async function busyRun({ page }, { project, copy, branch }) {
  await projectButton(page, copy).click()
  const select = page.getByRole('combobox', { name: 'Discussion', exact: true })
  await select.selectOption(branch.id)
  await button(page, '← Return to parent').click()
  await selectedRow(page)
  await projectButton(page, project).click()
  await select.selectOption(branch.id)
  await button(page, '← Return to parent').click()
  await selectedRow(page)
  console.log('Passed exact return via keyboard, Explore, What if, saved branch, restart, backup and JSON privacy.')
  await chooseModel(page, 'ui-slow')
  await box(page).fill('Separate projects')
  await button(page, 'Send').click()
  await button(page, 'Stop').waitFor()
  const previous = (await history(page, project.id)).at(-1)
  await assert.rejects(invoke(page, 'stop_run', { id: project.id, runId: previous.id }))
  await projectButton(page, copy).click()
  await button(page, 'Use Codex CLI').click()
  await box(page).fill('Draft belongs to B')
  await box(page).evaluate((el) => el.setSelectionRange(2, 7))
  await page.waitForFunction(() => document.querySelector('.question-input').selectionStart === 2)
  const wide = await narrow(page)
  assert.ok(await button(page, 'Send').isDisabled())
  assert.equal(await button(page, 'Send').getAttribute('aria-describedby'), 'send-busy')
  const run = (await history(page, project.id))[0].id.slice(0, 6)
  const explanation = await page.locator('#send-busy').innerText()
  assert.ok(explanation.includes('another project (run ' + run + ')'))
  assert.ok(!explanation.includes(project.title) && !explanation.includes(project.folder))
  assert.equal(await projectButton(page, project).locator('.project-run').textContent(), 'Run ' + run)
  assert.equal(await projectButton(page, copy).locator('.project-run').count(), 0)
  await button(page, 'Show run').click()
  await button(page, 'Stop run').click()
  await page.locator('.sim-progress [data-state="Stopped"]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.draft-status').click()
  await page.getByText('Draft belongs to B', { exact: true }).click()
  await page.locator('.ask-actions button.primary:enabled').waitFor()
  assert.equal(await box(page).inputValue(), 'Draft belongs to B')
  assert.deepEqual(await box(page).evaluate((el) => [el.selectionStart, el.selectionEnd]), [2, 7])
  assert.equal((await history(page, copy.id)).length, 2)
  assert.equal((await history(page, project.id))[0].state, 'Stopped')
  await box(page).fill('')
  await wide()
  console.log('Passed cross-project run recovery, stale Stop, history isolation and caret restoration.')
}

export async function regression(launch, quit) {
  const app = await launch(true)
  await protectLiveAnswer(app)
  const original = await exactQuote(app)
  await quit()
  const reopened = await launch()
  await busyRun(reopened, original)
  await quit()
}

export async function actions(launch, quit) {
  const app = await launch(true)
  const { page } = app
  await page.keyboard.press('Control+k')
  await field(page, 'Find actions').fill('provider')
  assert.equal(await page.locator('.project-hits button').count(), 1)
  await page.keyboard.press('Escape')
  const p = await seed(app)
  const search = field(page, 'Find in project')
  await box(page).fill('Keep writing')
  await box(page).evaluate((el) => el.setSelectionRange(1, 4))
  assert.deepEqual(await box(page).evaluate((el) => [el.selectionStart, el.selectionEnd]), [1, 4])
  await page.keyboard.press('Control+k')
  await search.fill('> 0.1')
  await button(page, 'Search literally').click()
  await page.locator('.project-hits button').first().waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await focused(box(page)))
  assert.deepEqual(await box(page).evaluate((el) => [el.selectionStart, el.selectionEnd]), [1, 4])
  // Simulate a project switch after commands were captured. Re-resolving the
  // command may never open the other project's inbox.
  await page.keyboard.press('Control+k')
  await search.fill('>what changed')
  await page.locator('.workspace').evaluate((el) => {
    el.dataset.project = 'removed'
  })
  await search.press('Enter')
  const stale = page.getByRole('dialog', { name: 'Navigation' })
  await stale.getByText(/no longer available/).waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'Review inbox' }).count(), 0)
  await page.locator('.workspace').evaluate((el, id) => {
    el.dataset.project = id
  }, p.id)
  await page.keyboard.press('Escape')
  await action(page, 'what changed')
  await page.getByRole('dialog', { name: 'Review inbox' }).waitFor()
  await page.keyboard.press('Escape')
  await action(page, 'runs')
  await page.locator('dialog .sim-history').waitFor()
  await page.keyboard.press('Escape')
  await action(page, 'challenge')
  await page
    .getByRole('dialog')
    .filter({ hasText: /review/i })
    .waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await history(page, p.id)).length, 1)
  assert.equal(await box(page).inputValue(), 'Keep writing')
  await box(page).fill('')
  console.log(
    'Passed startup actions, literal search, selection restoration and review commands without dispatching a request.',
  )
  await quit()
}

export async function find(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app, 'Only this branch', table + '\n' + 'μQ '.repeat(60))
  const question = box(page)
  await question.fill('An unfinished edit')
  await question.evaluate((el) => el.setSelectionRange(2, 8))
  const press = (key) => page.keyboard.press(key)
  await press('Control+f')
  const search = field(page, 'Find in discussion')
  await search.fill('1.05625')
  const result = page.locator('.discussion-find [role=status]')
  await result.getByText('1 of 2', { exact: true }).waitFor()
  await search.press('Enter')
  assert.equal(await result.textContent(), '2 of 2')
  assert.equal(await page.evaluate(() => [...CSS.highlights.get('conversation-match')][0].startOffset), 106)
  await search.press('Enter')
  assert.equal(await result.textContent(), '1 of 2 · wrapped')
  await search.press('Shift+Enter')
  assert.equal(await result.textContent(), '2 of 2 · wrapped')
  await search.fill('μQ')
  assert.equal(await result.textContent(), '1 of 60')
  await search.fill('Only this branch')
  assert.equal(await result.textContent(), '1 of 1')
  await page.getByLabel('Recorded inputs').check()
  assert.equal(await result.textContent(), '1 of 2')
  await search.press('Enter')
  assert.ok(await page.locator('.recorded-input').evaluate((el) => el.open))
  const visibility = await page.evaluate(() => {
    const [range] = CSS.highlights.get('conversation-match')
    const hit = range.getBoundingClientRect()
    const input = range.startContainer.parentElement.closest('pre')
    const log = document.querySelector('.discussion-log')
    return {
      hasScroll: input.scrollHeight > input.clientHeight,
      visible: [input, log].every((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return hit.top >= top && hit.bottom <= bottom
      }),
    }
  })
  assert.deepEqual(visibility, { hasScroll: true, visible: true })
  await search.fill('a'.repeat(100_000))
  assert.match(await result.textContent(), /shorter passage|No matches/)
  await search.fill('μQ')
  assert.equal(await result.textContent(), '1 of 60')
  await search.press('Escape')
  await page.locator('.question-input:focus').waitFor()
  assert.equal(await page.locator('.recorded-input').evaluate((el) => el.open), false)
  assert.deepEqual(await question.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), [
    'An unfinished edit',
    2,
    8,
  ])
  assert.equal(await page.evaluate(() => CSS.highlights.has('conversation-match')), false)
  await press('Shift+F6')
  await page.locator('.discussion-log:focus').waitFor()
  await press('F6')
  await page.locator('.question-input:focus').waitFor()
  await press('Control+k')
  await press('F6')
  assert.ok(await focused(field(page, 'Find in project')))
  await press('Escape')
  await question.fill('')
  await press('Control+n')
  await box(page).fill('Another project')
  await button(page, 'Save locally').click()
  await page.locator('.turn').getByText('Another project', { exact: true }).waitFor()
  await button(page, 'Project tree').click()
  await projectButton(page, p).focus()
  await press('ArrowDown')
  assert.ok(
    await page
      .locator('.project-list .project')
      .last()
      .evaluate((el) => document.activeElement === el),
  )
  await press('ArrowUp')
  assert.ok(await focused(projectButton(page, p)))
  assert.ok(await page.locator('.tree-map').isVisible())
  await press('Enter')
  await page.locator('.answer').waitFor()
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed both repeated values, 60 Unicode hits, input-only scope, wrapping, F6, modal focus and project activation.',
  )
}

export async function travel(launch, quit) {
  const app = await launch(true)
  const { page } = app
  const p = await seed(app, 'First visit')
  const press = (key) => page.keyboard.press(key)
  const b = page.locator('.question-bubble').filter({ hasText: 'Second visit' })
  await box(page).fill('Never lose this')
  await box(page).evaluate((el) => el.setSelectionRange(2, 7))
  await button(page, 'New question here').click()
  await box(page).fill('Second visit')
  await button(page, 'Save locally').click()
  await b.waitFor()
  await button(page, 'References').click()
  await b.waitFor({ state: 'hidden' })
  await press('Alt+ArrowLeft')
  await b.waitFor()
  await press('Alt+ArrowLeft')
  await page.locator('.answer').waitFor()
  assert.equal(await box(page).inputValue(), 'Never lose this')
  await press('Alt+ArrowRight')
  await b.waitFor()
  await press('Control+Shift+k')
  const recent = field(page, 'Filter recent discussions')
  await recent.waitFor()
  assert.equal(await page.locator('.ws-find-list button').count(), 2)
  await recent.press('ArrowDown')
  await press('Escape')
  await b.waitFor()
  await press('Control+Shift+k')
  await recent.fill('First visit')
  assert.match(await page.locator('.ws-find-list .is-active strong').textContent(), /First visit/)
  await recent.press('Enter')
  await page.locator('.answer').waitFor()
  await press('Alt+ArrowRight')
  await page.locator('.answer').waitFor()
  await box(page).fill('')
  await press('Control+n')
  await box(page).fill('A different project')
  await button(page, 'Save locally').click()
  await page.locator('.question-bubble').filter({ hasText: 'different project' }).waitFor()
  await press('Control+Shift+k')
  await recent.fill('Second visit')
  await recent.press('Enter')
  await b.waitFor()
  assert.equal((await history(page, p.id)).length, 1)
  await quit()
  console.log(
    'Passed Back, Forward, Recent cancellation, new route, unsent question, cross-project restore and no extra launches.',
  )
}

export async function outline(launch, quit) {
  const app = await launch(true)
  const p = await seed(app, 'Initial measurement')
  const thread = await app.page.getByLabel('Discussion', { exact: true }).inputValue()
  await app.page.evaluate(
    async ({ id, thread }) => {
      for (let i = 2; i <= 100; i++)
        await window.__TAURI_INTERNALS__.invoke('save_conversation', {
          input: {
            id: crypto.randomUUID(),
            projectId: id,
            threadId: thread,
            question: 'Question ' + i,
            excerpts: [],
          },
        })
    },
    { id: p.id, thread },
  )
  await quit()
  const { page } = await launch()
  await projectButton(page, p).click()
  await page.locator('.turn').nth(99).waitFor()
  await box(page).fill('Still writing')
  await box(page).evaluate((el) => el.setSelectionRange(1, 5))
  const area = page.locator('.discussion-log')
  await area.evaluate((el) => {
    el.scrollTop = 100
  })
  await action(page, 'question outline')
  const search = field(page, 'Filter questions')
  await search.waitFor()
  assert.equal(await page.locator('[data-outline]').count(), 100)
  await search.fill('unanswered')
  assert.equal(await page.locator('[data-outline]').count(), 99)
  await search.press('ArrowUp')
  await search.press('Enter')
  await page.locator('.question-bubble:focus').filter({ hasText: 'Question 100' }).waitFor()
  await button(page, 'Back to reading position').click()
  await page.waitForFunction(() => Math.abs(document.querySelector('.discussion-log').scrollTop - 100) < 2)
  assert.deepEqual(await box(page).evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), [
    'Still writing',
    1,
    5,
  ])
  await action(page, 'toggle reading view')
  await button(page, 'Exit reading view').first().waitFor()
  assert.equal(await page.locator('.reading-turn').count(), 100)
  await button(page, 'Show details').last().click()
  assert.equal(await page.locator('.reading-turn').count(), 99)
  await page.keyboard.press('Control+f')
  const find = field(page, 'Find in discussion')
  await find.fill('Initial measurement')
  await page.getByLabel('Recorded inputs').check()
  await find.press('Enter')
  assert.ok(await page.locator('.recorded-input').evaluate((el) => el.open))
  await page.keyboard.press('Escape')
  await button(page, 'Exit reading view').first().click()
  assert.equal((await history(page, p.id)).length, 1)
  await box(page).fill('')
  await quit()
  console.log(
    'Passed 100-question outline, unanswered filter, position, draft selection, folded input, reading view and zero extra requests.',
  )
}

export async function keys(launch, quit) {
  const app = await launch(true)
  const { page, pid } = app
  const p = await seed(app)
  await action(page, 'remap shortcuts')
  const record = button(page, 'Record Find in discussion')
  await record.press('Enter')
  await record.press('Control+k')
  await page.getByRole('alert').filter({ hasText: 'Conflicts with Find in project' }).waitFor()
  await record.press('Control+c')
  await page.getByRole('alert').filter({ hasText: 'Reserved' }).waitFor()
  await record.press('Escape')
  await record.press('Enter')
  await record.press('Control+Shift+g')
  await button(page, 'Apply Ctrl+Shift+G').press('Enter')
  await page.getByText('Shortcuts saved on this computer.').waitFor()
  await page.keyboard.press('Escape')
  const find = field(page, 'Find in discussion')
  await box(page).press('Control+f')
  assert.equal(await find.count(), 0)
  await box(page).press('Control+Shift+g')
  await find.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await button(page, 'Find in discussion').getAttribute('aria-keyshortcuts'), 'Control+Shift+G')
  await page.keyboard.press('F1')
  await page.getByText('Ctrl+Shift+G', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.match(
    native(pid, 'bar').items[1].children.find((c) => c.title.startsWith('Find in discussion')).title,
    /Ctrl\+Shift\+G/i,
  )
  await quit()
  const next = await launch()
  const second = next.page
  await projectButton(second, p).click()
  await second.locator('.answer').waitFor()
  await box(second).press('Control+Shift+g')
  await field(second, 'Find in discussion').waitFor()
  await second.keyboard.press('Escape')
  await action(second, 'remap shortcuts')
  const outline = button(second, 'Record Question outline')
  await outline.press('Enter')
  await outline.press('Control+Enter')
  await button(second, 'Apply Ctrl+Enter').press('Enter')
  await second.getByText('Shortcuts saved on this computer.').waitFor()
  await button(second, 'Sending questions').click()
  await second.getByLabel('Send shortcut').selectOption('modifier')
  await second.getByRole('alert').filter({ hasText: 'Conflicts with Send question' }).waitFor()
  await button(second, 'Remap shortcuts').click()
  await button(second, 'Reset all shortcuts').press('Enter')
  await second.getByText('Shortcuts saved on this computer.').waitFor()
  await second.keyboard.press('Escape')
  await box(second).press('Control+f')
  await field(second, 'Find in discussion').waitFor()
  assert.equal((await history(second, p.id)).length, 1)
  await second.keyboard.press('Escape')
  await quit()
  console.log(
    'Passed native remap, focus, conflicts, keyboard cancel, protection, persistence, Send change and reset.',
  )
}
