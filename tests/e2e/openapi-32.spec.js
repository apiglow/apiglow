import { test, expect } from '@playwright/test'
import { clickNavOp, credentialsCard, mockApi, panelField, send, tryIt } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-32.html'

async function goto(page) {
  await page.goto(PAGE)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

test('the query method and a free-form method are documented and sent', async ({ page }) => {
  const calls = await mockApi(page)
  await goto(page)

  await clickNavOp(page, 'searchPets')
  await expect(page.locator('main h1')).toHaveText('Search pets')
  await expect(page.locator('main header .badge').first()).toHaveText('query')
  await expect(page.locator('main #responses')).toContainText('Matching pets')

  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].method).toBe('QUERY')
  expect(calls[0].url).toBe('https://api.e2e.test/v3/pets')
  expect(JSON.parse(calls[0].body)).toEqual({ q: 'Rex' })

  await clickNavOp(page, 'purgePets')
  await expect(page.locator('main header .badge').first()).toHaveText('purge')
  await send(page)
  await expect.poll(() => calls.length).toBe(2)
  expect(calls[1].method).toBe('PURGE')
})

test('an in: querystring parameter goes out as-is, without re-encoding', async ({ page }) => {
  const calls = await mockApi(page)
  await goto(page)

  await clickNavOp(page, 'findPets')
  await expect(tryIt(page)).toContainText('Query string')
  await panelField(page, 'filter').fill("$.pets[?(@.name=='Rex')]")

  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(decodeURIComponent(calls[0].url)).toBe(
    "https://api.e2e.test/v3/pets/find?$.pets[?(@.name=='Rex')]",
  )
})

test('mutualTLS and the device flow state their browser limit', async ({ page }) => {
  await goto(page)
  await clickNavOp(page, 'streamPets')

  const auth = page.locator('api-endpoint-doc details', { hasText: 'Authentication' })
  await expect(auth).toContainText('cannot present a client certificate')
  await expect(auth).toContainText('polls the token endpoint outside the browser')

  const credentials = credentialsCard(page)
  await expect(credentials).toContainText('cannot present a client certificate')
  await credentials.getByLabel('Credentials').selectOption('deviceOauth')
  await expect(credentials).toContainText('polls the token endpoint outside the browser')
})

test('the nav is a tag hierarchy labelled by the tag summaries', async ({ page }) => {
  await goto(page)

  const pets = page.locator('api-nav details[data-group="Pets"]')
  const streams = page.locator('api-nav details[data-group="Streams"]')
  await expect(pets.locator('> summary')).toContainText('Pet catalogue')
  await expect(pets.locator('> summary')).toContainText('3')
  await expect(pets.locator('details[data-group="Streams"]')).toBeAttached()
  await expect(page.locator('api-nav ul.menu > li > details[data-group="Streams"]')).toHaveCount(0)
  await expect(streams.locator('> summary')).toContainText('Live streams')
  await expect(page.locator('api-nav ul.menu > li > details[data-group="Orphans"]')).toBeAttached()

  await clickNavOp(page, 'streamPets')
  await expect(page.locator('main h1')).toHaveText('Stream pets')
})

test('a deep link into a subgroup opens every group above it', async ({ page }) => {
  await page.goto(`${PAGE}#/op/streamPets`)
  await expect(page.locator('main h1')).toHaveText('Stream pets')
  await expect(page.locator('api-nav details[data-group="Pets"]')).toHaveAttribute('open', '')
  await expect(page.locator('api-nav details[data-group="Streams"]')).toHaveAttribute('open', '')
  await expect(page.locator('api-nav a[data-op-id="streamPets"]')).toHaveClass(/menu-active/)
})

test('a tag whose kind is not navigational badges the operation instead', async ({ page }) => {
  await goto(page)

  await expect(page.locator('api-nav details[data-group="partner"]')).toHaveCount(0)
  await clickNavOp(page, 'findPets')
  const label = page.locator('main header .badge', { hasText: 'Partners' })
  await expect(label).toBeVisible()
  await expect(label).toHaveAttribute('title', 'Reserved for the partner network')
})

test('a sequential media type displays the schema of a stream item', async ({ page }) => {
  await goto(page)
  await clickNavOp(page, 'streamPets')
  const responses = page.locator('main #responses')
  await expect(responses).toContainText('text/event-stream')
  await expect(responses).toContainText('Stream item')
  await expect(responses).toContainText('name')
})
