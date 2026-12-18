import assert from 'node:assert/strict'

// Scope the popup to the active review. Escape must dismiss the picker alone.
export function modelPicker(page) {
  const modal = page.locator('dialog[open]')
  const panel = modal.locator('[data-model-picker-content]')
  const trigger = (label) => modal.getByRole('button', { name: label + ' model', exact: true })
  const current = (label) => trigger(label).getAttribute('title')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const search = panel.getByRole('combobox', { name: 'Search models', exact: true })
  const model = (id) => panel.locator('[data-model-id="' + id + '"]')
  const field = (name) => panel.getByRole('textbox', { name, exact: true })
  const effort = modal.getByRole('radiogroup', { name: 'Reasoning effort', exact: true })
  const tier = modal.getByRole('radiogroup', { name: 'Service tier', exact: true })
  const radio = (group, name) => group.getByRole('radio', { name, exact: true })
  async function open(label) {
    await trigger(label).click()
    await search.waitFor()
  }
  async function close() {
    await panel.waitFor()
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert.ok(await modal.isVisible())
  }
  return { panel, current, button, click, open, close, search, model, field, effort, tier, radio }
}
