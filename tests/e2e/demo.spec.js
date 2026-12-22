import { expect, test } from '@playwright/test'
import {
  credentialsCard,
  expectResponded,
  openTryItIfMobile,
  panelField,
  send,
  tryIt,
} from './helpers.js'

async function gotoDemo(page, hash = '') {
  await page.goto(`/${hash}`)
  await expect(page.locator('html')).toHaveAttribute('data-mock-api', 'ready')
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

test('the mocked API answers a try-it send, same-origin and unproxied', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/op/getInventory')

  const base = new URL('/demo-api/v3', page.url()).href
  await expect(tryIt(page)).toContainText(`${base}/store/inventory`)

  await send(page)
  await expectResponded(page)
  const response = tryIt(page).locator('.api-response-view')
  await expect(response).toContainText('200')
  await expect(response).toContainText('"available": 2')
})

test('the mocked API is stateful: a created pet is readable back', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/op/addPet')
  await openTryItIfMobile(page)
  await tryIt(page)
    .locator('textarea')
    .first()
    .fill('{"name": "Pixel", "photoUrls": [], "status": "pending"}')
  await send(page)
  await expectResponded(page)

  const created = await tryIt(page).locator('.api-response-view').textContent()
  const id = /"id":\s*(\d+)/.exec(created)?.[1]
  expect(id).toBeTruthy()

  await gotoDemo(page, '#/s/petstore/op/getPetById')
  await openTryItIfMobile(page)
  await panelField(page, 'petId').fill(id)
  await send(page)
  await expectResponded(page)
  await openTryItIfMobile(page)
  await expect(tryIt(page).locator('.api-response-view')).toContainText('Pixel')
})

test('the shipped scenario runs green against the mock', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/scenario/order-a-pet')
  const view = page.locator('api-scenario-view')
  await expect(view.locator('li[data-step-id]')).toHaveCount(3)

  await view.getByRole('button', { name: 'Run all' }).click()
  await expect(view.getByRole('status')).toContainText('3/3 steps succeeded')
  for (let i = 0; i < 3; i++) {
    await expect(view.locator('li[data-step-id]').nth(i)).toHaveAttribute('data-step-status', 'ok')
  }
})

test('the failure showcase: a 429 raises the Retry chip with its countdown', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/op/failRateLimit')
  await openTryItIfMobile(page)
  await send(page)
  await expectResponded(page)
  await expect(tryIt(page).locator('.api-response-view')).toContainText('429')
  const strip = tryIt(page).locator('[data-insight-strip]')
  await expect(strip).toContainText('Retry')
  await expect(strip).toContainText(/in \d+\s?s/)
})

test('the failure showcase: a bad payload gets the structured 422 body', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/op/failValidation')
  await openTryItIfMobile(page)
  await tryIt(page).locator('textarea').first().fill('{"email": "nope", "quantity": 0}')
  await send(page)
  await expectResponded(page)
  const response = tryIt(page).locator('.api-response-view')
  await expect(response).toContainText('422')
  await expect(response).toContainText('"errors"')
  await expect(response).toContainText('"/email"')
  await expect(response).toContainText('"/quantity"')
})

test('the failure showcase: the 500 renders as an explained failure', async ({ page }) => {
  await gotoDemo(page, '#/s/petstore/op/failServerError')
  await openTryItIfMobile(page)
  await send(page)
  await expectResponded(page)
  const response = tryIt(page).locator('.api-response-view')
  await expect(response).toContainText('500')
  await expect(response).toContainText('Deliberate internal error')
})

test('the OAuth authorization-code flow round-trips inside the worker', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'worker-controlled return navigation is Chromium-only under Playwright',
  )
  await gotoDemo(page, '#/s/petstore/op/addPet')
  await openTryItIfMobile(page)

  const card = credentialsCard(page)
  if (!(await card.getAttribute('open'))) await card.locator('summary').click()
  await expect(card.getByLabel('Client ID')).toHaveValue('demo-client')
  await card.getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('h1')).toContainText('Demo authorization server')
  await page.getByRole('link', { name: 'Authorize' }).click()

  await expect(page.locator('.toast .alert-success')).toContainText('saved in environment')
  expect(new URL(page.url()).searchParams.has('code')).toBe(false)
})

test('the frozen witness spec is not downloaded until selected', async ({ page }) => {
  const witnessRequests = []
  page.on('request', (request) => {
    if (request.url().includes('/demo/schemas/github.json')) witnessRequests.push(request.url())
  })
  await gotoDemo(page, '#/s/petstore/op/getInventory')
  await expect(page.locator('spec-switcher')).toContainText('Petstore')
  expect(witnessRequests).toHaveLength(0)
})

test('an unknown endpoint under the mocked prefix answers a JSON 404', async ({ page }) => {
  await gotoDemo(page)
  const body = await page.evaluate(async () => {
    const response = await fetch('/demo-api/v3/nope')
    return { status: response.status, json: await response.json() }
  })
  expect(body.status).toBe(404)
  expect(body.json.message).toContain('/nope')
})
