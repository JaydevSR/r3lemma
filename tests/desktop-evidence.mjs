import assert from 'node:assert/strict'

const button = (where, name) => where.getByRole('button', { name, exact: true })
const saved = (page) => page.locator('.saved').filter({ hasText: 'Saved locally' }).waitFor()
const inspect = (page, name) => page.getByRole('dialog', { name, exact: true }).waitFor()
const close = (page) => button(page, 'Close node').click()
const reference = 'Two-factor comparison protocol'
const method = 'Full factorial designs'
const finding = 'Both inputs affect Q'

async function follow(page, title) {
  await button(page, 'Connections').click()
  await page.locator('.ins-linked button').filter({ hasText: title }).click()
  await inspect(page, title)
}

async function checkCounts(page, title, citations) {
  for (const count of ['1 section', '1 knowledge item', citations + ' citations']) {
    await button(page, title + ' · ' + count).waitFor()
  }
}

async function checkLocations(page, locations) {
  await checkCounts(page, reference, locations.length)
  await button(page, reference + ' · ' + locations.length + ' citations').click()
  const rows = page.locator('.kg-usage-row')
  assert.equal(await rows.count(), locations.length)
  for (const [locator, title] of locations) {
    await rows.filter({ hasText: locator }).click()
    await inspect(page, title)
    await button(page, 'Connections').click()
    const backlink = page.locator('.ins-linked').filter({ hasText: reference }).filter({ hasText: locator })
    assert.equal(await backlink.count(), 1)
    await close(page)
    await page.locator('.kg-ref-row[aria-current="true"]').filter({ hasText: reference }).waitFor()
  }
  await button(page, 'Close usage').click()
}

const remaining = [
  ['Page 3', 'Controlled runs'],
  ['Equation 7', finding],
]

export async function testEvidence(page) {
  const modal = page.locator('dialog[open]')
  await page.locator('.tree-map').focus()
  for (const key of ['Home', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'Enter']) await page.keyboard.press(key)
  await inspect(page, 'Sources of variation')
  await follow(page, finding)
  await follow(page, 'Simulation table')
  await page.locator('.ins-modal').filter({ hasText: '1.05625' }).waitFor()
  await close(page)
  await follow(page, 'Difference calculation')
  await close(page)
  await follow(page, 'Two-factor design')
  await follow(page, method)
  await page
    .locator('.ins-modal')
    .filter({ hasText: 'numerical values come from the project data' })
    .waitFor()
  for (let i = 0; i < 4; i++) await close(page)
  assert.equal(await page.locator('.node-main[aria-current] strong').innerText(), 'Sources of variation')

  await button(page, 'Knowledge graph').click()
  const data = page.locator('.kg-point[data-id="dataset"]')
  const filter = page.locator('.kg-filters [data-kind="Data"]')
  await filter.click()
  assert.equal(await data.count(), 0)
  await filter.click()
  await button(page, 'Fit graph').click()
  await data.click()
  await inspect(page, 'Simulation table')
  await close(page)
  await page.locator('.kg-near').click()
  await page.locator('.kg-point[data-id="controlled"]').waitFor()
  await page.locator('.kg-point[data-id="effects"]').waitFor()
  assert.equal(await page.locator('.kg-point[data-id="ref1"]').count(), 0)
  await data.focus()
  await page.keyboard.press('ArrowRight')
  if (await data.getAttribute('aria-current')) await page.keyboard.press('ArrowLeft')
  const selected = page.locator('.kg-point[aria-current="true"]')
  const title = await selected.locator('span').innerText()
  assert.notEqual(title, 'Simulation table')
  await page.keyboard.press('Enter')
  await inspect(page, title)
  await close(page)
  assert.equal(await selected.locator('span').innerText(), title)
  await page.locator('.kg-near').click()

  await button(page, 'Add item').click()
  await modal.locator('input[name=title]').fill('Comparison notes')
  await modal.getByLabel('Item type').selectOption('Note')
  await modal.locator('select[name=link]').selectOption('effects')
  await button(modal, 'Create item').click()
  await saved(page)
  await button(page, 'Edit node').click()
  await page.locator('.ins-modal input[name=title]').fill('Shared comparison notes')
  await button(page, 'Save changes').click()
  await saved(page)
  await close(page)
  await button(page, 'Link items').click()
  await modal.locator('[name=from]').selectOption('controlled')
  await modal.locator('[name=to]').selectOption({ label: 'Shared comparison notes · Note' })
  await modal.locator('[name=relation]').selectOption('Discusses')
  await button(modal, 'Add link').click()
  await saved(page)
  const note = button(page.locator('.kg-viewport'), 'Note · Shared comparison notes')
  assert.equal(await note.count(), 1)
  await note.click()
  await button(page, 'Connections').click()
  for (const name of ['Sources of variation', 'Controlled runs']) {
    await page.locator('.ins-linked').filter({ hasText: name }).filter({ hasText: 'Incoming' }).waitFor()
  }
  await close(page)

  await button(page, 'References').click()
  async function addSource(title, url, expected, from, locator) {
    await button(page, 'Add reference').click()
    await modal.locator('input[name=title]').fill(title)
    await modal.locator('input[name=citation]').fill('Example author, Methods')
    await modal.locator('input[name=year]').fill('2026')
    await modal.locator('input[name=url]').fill(url)
    if (from) {
      await modal.locator('select[name=link]').selectOption(from)
      await modal.locator('input[name=locator]').fill(locator)
    }
    await button(modal, 'Create reference').click()
    await inspect(page, expected)
    await saved(page)
  }
  const row = (text) => modal.locator('.kg-links .ws-row').filter({ hasText: text })
  await addSource(
    'Same handbook',
    'https://www.itl.nist.gov/div898/handbook/pri/section3/pri333.htm',
    method,
    'controlled',
    'Second design passage',
  )
  await close(page)
  await checkCounts(page, method, 3)
  await button(page, 'Link ' + method).click()
  await row('Second design passage').getByTitle('Remove link').click()
  await row('Second design passage').waitFor({ state: 'detached' })
  await button(modal, 'Close dialog').click()
  await saved(page)
  await checkCounts(page, method, 2)
  await addSource('Methods notes', '', 'Methods notes')
  await close(page)
  await addSource('methods  NOTES', '', 'Methods notes')
  await close(page)
  await addSource('Draft protocol', 'doi:10.1234/Study.A', 'Draft protocol', 'controlled', 'Page 3')
  await close(page)
  await addSource(
    'Reused DOI',
    'https://dx.doi.org/10.1234/study.a',
    'Draft protocol',
    'finding',
    'Equation 7',
  )
  await button(page, 'Edit node').click()
  await page.locator('.ins-modal input[name=title]').fill(reference)
  await page.locator('.ins-modal [name=citation]').fill('Corrected author, Methods')
  await button(page, 'Save changes').click()
  await saved(page)
  await close(page)
  assert.equal(await page.locator('.kg-ref-row').count(), 4)
  await checkCounts(page, reference, 2)

  const links = () => button(page, 'Link ' + reference).click()
  const locator = modal.locator('[name=locator]')
  await links()
  await modal.locator('[name=from]').selectOption('controlled')
  await locator.fill(' Page 3 ')
  await button(modal, 'Add link').click()
  await modal.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
  await locator.fill('Page 4')
  await button(modal, 'Add link').click()
  await saved(page)
  await links()
  await row('Page 4').getByTitle('Edit link').click()
  await locator.fill('Page 3')
  await button(modal, 'Save link').click()
  await modal.getByRole('alert').waitFor()
  await locator.fill('Page 5')
  await button(modal, 'Save link').click()
  await saved(page)
  await links()
  await modal.locator('[name=from]').selectOption('methods')
  await modal.locator('[name=relation]').selectOption('Related to')
  await button(modal, 'Add link').click()
  await saved(page)
  await links()
  await row('Related to').getByTitle('Edit link').click()
  await modal.locator('[name=from]').selectOption('effects')
  await modal.locator('[name=relation]').selectOption('Uses')
  await button(modal, 'Save link').click()
  await saved(page)
  await checkLocations(page, [...remaining, ['Page 5', 'Controlled runs']])
  await links()
  await row('Page 5').getByTitle('Remove link').click()
  await row('Page 5').waitFor({ state: 'detached' })
  await button(modal, 'Close dialog').click()
  await saved(page)
  await checkCounts(page, reference, 2)
  await button(page, 'Project tree').click()
}

export async function checkEvidenceReopened(page) {
  await button(page, 'References').click()
  await checkCounts(page, method, 2)
  await button(page, method + ' · 2 citations').click()
  for (const locator of ['Table 3.2', '§5.3.3.3']) {
    await page.locator('.kg-usage-row').filter({ hasText: locator }).waitFor()
  }
  await page.locator('.kg-ref-row').filter({ hasText: 'Corrected author, Methods' }).waitFor()
  await checkLocations(page, remaining)
  await button(page, 'Show usage for ' + reference).click()
  assert.equal(await page.locator('.kg-usage-row').count(), 3)
  await page
    .locator('.kg-usage-row')
    .filter({ hasText: 'Sources of variation' })
    .filter({ hasText: 'Uses' })
    .waitFor()
  await button(page, 'Project tree').click()
}
