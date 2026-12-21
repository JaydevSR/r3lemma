import assert from 'node:assert/strict'

// The destination is part of the name even if the visual label is clipped.
export function modelTrigger(where, label) {
  const name = new RegExp('^' + label.replace(/[^a-zA-Z0-9 ]/g, (ch) => '\\' + ch) + ' · .+')
  return where.getByRole('button', { name })
}

// Scope the popup to the active review. Escape must dismiss the picker alone.
export function modelPicker(page) {
  const modal = page.locator('dialog[open]')
  const panel = modal.locator('[data-model-picker-content]')
  const trigger = (label) => modelTrigger(modal, label + ' model')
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
    const button = trigger(label)
    const displayed = await button.locator('[data-chat-provider-model-picker-label]').innerText()
    assert.ok((await button.getAttribute('aria-label')).includes(displayed))
    await button.click()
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
