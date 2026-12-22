import { expect, test } from '@playwright/test'
import { editInDoc, gotoOp, mockApi, send } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-polymorphism.html'

test('the composite names its discriminator and labels variants by mapping key', async ({
  page,
}) => {
  await gotoOp(page, PAGE, 'createPet', 'Create a pet')
  const body = page.locator('main #body')

  await expect(body).toContainText('One of')
  await expect(body).toContainText('discriminator: petType')
  const options = body.locator('select[aria-label*="petType"] option')
  await expect(options).toHaveText([/^cat —/, /^dog —/, /^Lizard —/])
})

test('the discriminator property is the selector mirror, not a field', async ({ page }) => {
  await gotoOp(page, PAGE, 'createPet', 'Create a pet')
  const field = page.locator('main [aria-label="Try-it value for petType"]')

  await expect(field).toHaveValue('cat')
  await expect(field).toBeDisabled()
  await expect(page.locator('main [aria-label="Try-it value for livesLeft"]')).toBeVisible()
  await expect(page.locator('main [aria-label="Try-it value for packSize"]')).toHaveCount(0)
})

test('picking a variant rewrites the body and sends its key', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'createPet', 'Create a pet')

  await expect(page.locator('api-try-it-panel textarea')).toHaveValue(/"petType": "cat"/)

  await editInDoc(page, () =>
    page.locator('main select[aria-label*="petType"]').selectOption({ label: 'dog — object' }),
  )
  await expect(page.locator('main [aria-label="Try-it value for petType"]')).toHaveValue('dog')
  await editInDoc(page, () =>
    page.locator('main [aria-label="Try-it value for packSize"]').fill('4'),
  )

  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(JSON.parse(calls[0].body)).toEqual({ petType: 'dog', packSize: 4 })
})

test('a body arriving from elsewhere moves the variant picker', async ({ page }) => {
  await gotoOp(page, PAGE, 'createPet', 'Create a pet')

  await page.locator('api-try-it-panel textarea').fill('{"petType": "dog", "packSize": 4}')

  await expect(page.locator('main select[aria-label*="petType"]')).toHaveValue('1')
  await expect(page.locator('main [aria-label="Try-it value for packSize"]')).toHaveValue('4')
  await expect(page.locator('main [aria-label="Try-it value for livesLeft"]')).toHaveCount(0)
  await expect(page.locator('api-try-it-panel textarea')).toHaveValue(
    '{"petType": "dog", "packSize": 4}',
  )
})

test('a parent-side allOf hierarchy names its subtypes', async ({ page }) => {
  await gotoOp(page, PAGE, 'createAnimal', 'Create an animal')
  const body = page.locator('main #body')

  await expect(body).toContainText('discriminator: species → feline, Puppy')
  const row = body
    .locator('div')
    .filter({ has: page.locator('code:text-is("species")') })
    .last()
  await expect(row).toContainText('discriminator')
})
