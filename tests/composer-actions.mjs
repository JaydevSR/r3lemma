export async function composerAction(page, name) {
  const group = ['Add excerpt', 'Add source', 'Attach files or conversation'].includes(name)
    ? 'Add context'
    : 'Question actions'
  await page.getByRole('button', { name: group, exact: true }).click()
  const popup = page.getByRole('dialog', { name: group, exact: true })
  await popup.getByRole('button', { name, exact: typeof name === 'string' }).click()
  await popup.waitFor({ state: 'hidden' })
}
