import { expect, test } from '@playwright/test'
import {
  canSeeFileBytes,
  expectResponded,
  gotoFixture,
  gotoOp,
  mockApi,
  openSettings,
  panelParam,
  send,
  tryIt,
} from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-swagger2.html'

test('a 2.0 document renders, and the diagnostics say it was converted', async ({ page }) => {
  await gotoFixture(page, PAGE)
  await expect(page.locator('main')).toContainText('OpenAPI 3.0.4')
  await expect(page.locator('api-nav')).toContainText('Books')
  await expect(page.locator('main')).toContainText('https://api.e2e.test/v3')
  await expect(page.locator('main')).toContainText('X-Api-Key')

  await openSettings(page)
  const panel = page.locator('settings-panel .modal-box')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Converted from')
  await expect(panel).toContainText('Swagger 2.0')
})

test('the converted serialization is what leaves the browser', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'listBooks')

  const fill = async (name, first, second) => {
    const param = panelParam(page, name)
    await param.locator('input').first().fill(first)
    await param.getByRole('button', { name: '+ Add item' }).click()
    await param.locator('input').nth(1).fill(second)
  }
  await fill('shelves', 'scifi', 'classics')
  await fill('tags', 'new', 'used')
  await fill('columns', 'title', 'shelf')
  await send(page)
  await expectResponded(page)

  const url = new URL(calls[0].url)
  expect(url.searchParams.get('shelves')).toBe('scifi|classics')
  expect(url.searchParams.getAll('tags')).toEqual(['new', 'used'])
  expect(url.searchParams.get('columns')).toBe('title,shelf')
})

test('a formData file body gets a real file picker and is sent as multipart', async ({
  page,
  browserName,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'uploadCover')

  await expect(tryIt(page)).toContainText('multipart/form-data')
  await tryIt(page).getByLabel('bookId', { exact: true }).fill('7')
  await tryIt(page).getByLabel('caption', { exact: true }).fill('First edition')
  const picker = tryIt(page).locator('input[type="file"]')
  await expect(picker).toHaveCount(1)
  await picker.setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: Buffer.from('cover-bytes'),
  })

  await send(page)
  await expectResponded(page)
  expect(calls[0].url).toBe('https://api.e2e.test/v3/books/7/cover')
  expect(calls[0].headers['content-type']).toContain('multipart/form-data')
  expect(calls[0].body).toContain('First edition')
  if (canSeeFileBytes(browserName)) expect(calls[0].body).toContain('cover-bytes')
})

test('the body of an in: body parameter is pre-filled from the moved definition', async ({
  page,
}) => {
  await gotoOp(page, PAGE, 'createBook')
  const body = tryIt(page).locator('textarea').first()
  await expect(body).toHaveValue(/"title": "Dune"/)
  await expect(body).not.toHaveValue(/"id"/)
})

test('the audit names what the conversion could only approximate', async ({ page }) => {
  await gotoFixture(page, `${PAGE}#/audit`)
  const finding = page.locator('audit-report [data-rule-id="conversion-approximation"]')
  await expect(finding).toContainText('collectionFormat: tsv')
  await expect(finding).toContainText('GET /books')
})

test('a pipe-delimited value read back comes home as its own elements', async ({ page }) => {
  await gotoFixture(page, PAGE)
  const payload = { v: 1, path: {}, query: { shelves: 'scifi|classics' }, headers: [] }
  const req = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  await page.goto(`${PAGE}#/op/listBooks?req=${req}`)

  const shelves = panelParam(page, 'shelves')
  await expect(shelves.locator('input')).toHaveCount(2)
  await expect(shelves.locator('input').first()).toHaveValue('scifi')
  await expect(shelves.locator('input').nth(1)).toHaveValue('classics')
})
