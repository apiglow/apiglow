import { expect, test } from '@playwright/test'
import { gotoApp, panelField } from './helpers.js'

async function withoutTopLayer(page) {
  await page.addInitScript(() => {
    delete HTMLElement.prototype.showPopover
    delete HTMLElement.prototype.hidePopover
  })
}

test('without the Popover API, the {{var}} completion still opens and inserts', async ({
  page,
}) => {
  await withoutTopLayer(page)
  await gotoApp(page, '#/op/getPet')

  const field = panelField(page, 'petId')
  await field.fill('')
  await field.pressSequentially('{{')

  const completion = page.locator('ul[id^="api-var-complete"]')
  await expect(completion).toBeVisible()
  await expect(completion).toContainText('{{token}}')
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue('{{token}}')
  await expect(completion).toBeHidden()
})

test('without the Popover API, a long enum degrades to a native select', async ({ page }) => {
  await withoutTopLayer(page)
  await gotoApp(page, '#/op/listPets')

  const field = panelField(page, 'breed')
  await expect(field).not.toHaveAttribute('role', 'combobox')
  await expect(field.locator('option')).toHaveCount(13)
  await field.selectOption('bulldog')
  await expect(field).toHaveValue('bulldog')
})
