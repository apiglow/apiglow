import { expect, test } from '@playwright/test'
import { clickInDoc, clickNavOp, gotoFixture, mockApi, send, tryIt } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-keywords.html'

async function goto(page) {
  await gotoFixture(page, PAGE)
  await clickNavOp(page, 'createPayment')
  await expect(page.locator('main h1')).toHaveText('Create a payment')
}

test('the conditional keywords render as labeled panes', async ({ page }) => {
  await goto(page)
  const body = page.locator('main #body')

  await expect(body).toContainText('If — object')
  await expect(body).toContainText('Then — object')
  await expect(body).toContainText('Otherwise — object')
  await expect(body).toContainText('Must not match — object')
  await expect(body).toContainText('When iban is present')
  await expect(body).toContainText('cardNumber')
  await expect(body).toContainText('bic')
})

test('pattern keys are rows of the property table, badged as such', async ({ page }) => {
  await goto(page)
  const patternHead = page
    .locator('main #body div')
    .filter({ has: page.locator('code:text-is("^x-")') })
    .last()

  await expect(patternHead).toContainText('pattern')
  await expect(page.locator('main [aria-label*="^x-"]')).toHaveCount(0)
})

test('the remaining keywords join the constraint chips', async ({ page }) => {
  await goto(page)
  const body = page.locator('main #body')

  await expect(body).toContainText('keys: /^[a-z-]+$/')
  await expect(body).toContainText('no unevaluated properties')
  await expect(body).toContainText('requires: cardNumber → cvv')
  await expect(body).toContainText('contains string 1–2')
  await expect(body).toContainText('encoding: base64')
  await expect(body).toContainText('media type: image/png')
})

test('the structured editor still builds and sends the base shape', async ({ page }) => {
  const calls = await mockApi(page)
  await goto(page)

  await expect(page.locator('main #body')).toContainText('array<Currency>')
  await page.locator('main [aria-label="Try-it value for method"]').selectOption('card')

  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(JSON.parse(calls[0].body)).toMatchObject({ method: 'card' })
})

test('a tuple in a response documents each of its positions', async ({ page }) => {
  await goto(page)
  const responses = page.locator('main #responses')

  await expect(responses).toContainText('tuple[string, integer]')
  await expect(responses).not.toContainText('array<any>')
  const span = responses.locator('.api-row', { hasText: 'span' }).first()
  await expect(span).toContainText('Fixed [start, end] instants')
  const position = (index) =>
    span.locator('.api-row', { has: page.locator(`code:text-is("${index}")`) }).first()
  await expect(position(0)).toContainText('date-time')
  await expect(position(1)).toContainText('integer')
})

test('described enum values read as a list, and still fill the field', async ({ page }) => {
  await goto(page)
  const body = page.locator('main #body')
  const method = body.locator('li', { has: page.getByRole('button', { name: '"transfer"' }) })
  await expect(method).toContainText('Sent by bank transfer')

  const priority = body.locator('.api-row', { has: page.locator('code:text-is("priority")') })
  await expect(priority).not.toContainText('One of')
  await expect(priority.locator('li', { hasText: 'instant' })).toContainText(
    'Settled within seconds, for a fee',
  )

  await clickInDoc(page, priority.getByRole('button', { name: '"instant"' }))
  await expect(page.locator('main [aria-label="Try-it value for priority"]')).toHaveValue('instant')
  await expect(tryIt(page).locator('textarea')).toHaveValue(/"priority": "instant"/)
})
