import { expect, test } from '@playwright/test'
import { editInDoc, expectResponded, gotoOp, mockApi, panelField, send, tryIt } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-request.html'

test('allowReserved sends the value as typed, and allowEmptyValue only when asked', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'searchBooks')

  await panelField(page, 'filter').fill('shelves/scifi?live=1')
  await send(page)
  await expectResponded(page)
  expect(calls[0].url).toBe('https://api.e2e.test/v3/search?filter=shelves/scifi?live=1')

  await tryIt(page).getByText('Send empty (name=)').click()
  await send(page)
  await expectResponded(page)
  expect(calls[1].url).toContain('verbose=')
})

test('a cookie parameter is editable, reaches the cURL export, and says it will not be sent', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'searchBooks')

  await panelField(page, 'session').fill('sess-42')
  await expect(tryIt(page)).toContainText('Cookie parameters leave in a folded Cookie header')
  await expect(tryIt(page)).toContainText("-H 'Cookie: session=sess-42'")

  await send(page)
  await expectResponded(page)
  expect(calls[0].headers.cookie).toBeUndefined()
  await expect(tryIt(page)).toContainText('browsers drop the Cookie header')
  const row = page.locator('main #params .api-param-row', { hasText: 'session' })
  await expect(row).toContainText('Not delivered to the API from this page')
  await expect(
    row.getByRole('button', { name: /Cookie parameters leave in a folded Cookie header/ }),
  ).toBeVisible()
})

test('the cookie field mirrors between the doc and the panel', async ({ page }) => {
  await gotoOp(page, PAGE, 'searchBooks')
  const docField = page.locator('main [aria-label="Try-it value for session"]')
  await editInDoc(page, () => docField.fill('from-doc'))
  await expect(panelField(page, 'session')).toHaveValue('from-doc')
  await panelField(page, 'session').fill('from-panel')
  await expect(docField).toHaveValue('from-panel')
})

test('an XML body is pre-filled as XML and sent as typed', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'createBook')

  const body = tryIt(page).locator('textarea')
  await expect(body).toHaveValue(/<book id="7">/)
  await expect(body).toHaveValue(/<authors>\s*<author>Frank<\/author>\s*<\/authors>/)

  await send(page)
  await expectResponded(page)
  expect(calls[0].headers['content-type']).toBe('application/xml')
  expect(calls[0].body).toContain('<title>Dune</title>')
})

test('the XML shape is documented under the XML media type only', async ({ page }) => {
  const bothWays = async (section) => {
    const select = section.getByLabel('Media type')
    await expect(section).toContainText('XML <book>')
    await expect(section).toContainText('XML attribute')

    await select.selectOption({ label: 'application/json' })
    await expect(section).not.toContainText('XML <book>')
    await expect(section).not.toContainText('XML attribute')
    await expect(section).toContainText('authors')

    await select.selectOption({ label: 'application/xml' })
    await expect(section).toContainText('XML <book>')
  }

  await gotoOp(page, PAGE, 'createBook')
  await bothWays(page.locator('main #body'))
  await gotoOp(page, PAGE, 'searchBooks')
  await bothWays(page.locator('main #responses'))
})

test('the XML response example is shown as XML, not as JSON', async ({ page }) => {
  await gotoOp(page, PAGE, 'createBook')
  await expect(tryIt(page).locator('code.language-xml')).toContainText('<book id="7">')
})

test('a urlencoded body follows its encoding object', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'uploadBook')

  await expect(page.locator('main #body')).toContainText('Encoding')
  await expect(page.locator('main #body')).toContainText('reserved characters kept')

  await tryIt(page).getByLabel('tags', { exact: true }).fill('sci-fi,classic')
  await tryIt(page).getByLabel('path', { exact: true }).fill('shelves/a')
  await send(page)
  await expectResponded(page)
  expect(calls[0].body).toBe('tags=sci-fi&tags=classic&path=shelves/a')
})

test('a GET body stays in the cURL command, is said not to leave, and blocks nothing', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'lookupBooks')

  await expect(tryIt(page)).toContainText('A browser cannot send a body with GET')
  const body = tryIt(page).locator('textarea')
  await body.fill('{"title": "Dune"')
  await expect(tryIt(page)).toContainText("--data '")

  await send(page)
  await expectResponded(page)
  expect(calls[0].method).toBe('GET')
  expect(calls[0].body).toBeNull()
})

test('a header the browser will not send is named, and the request leaves without it', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'echoOrigin')
  const note = tryIt(page).getByText('The browser will not send these headers')
  await expect(note).toBeHidden()

  await tryIt(page).getByLabel('Header value').fill('https://elsewhere.example')
  await expect(note).toContainText(': Origin.')
  await expect(tryIt(page)).toContainText("-H 'Origin: https://elsewhere.example'")

  await send(page)
  await expectResponded(page)
  expect(calls[0].headers.origin).not.toBe('https://elsewhere.example')
})

test('a TRACE operation says the browser refuses it, instead of a network failure', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'traceEcho')

  await send(page)
  await expect(tryIt(page).locator('.alert-error')).toContainText(
    'Browsers refuse to send a TRACE request',
  )
  await expect(tryIt(page)).not.toContainText('Request failed at network level')
  expect(calls).toHaveLength(0)
})

test("a relative operation server resolves against the document's own URI", async ({ page }) => {
  const calls = await mockApi(page)
  await gotoOp(page, PAGE, 'pingLegacy')

  await expect(page.locator('main')).toContainText('https://api.e2e.test/v2/ping')
  await expect(tryIt(page)).toContainText('https://api.e2e.test/v2/ping')
  await send(page)
  await expectResponded(page)
  expect(calls[0].url).toBe('https://api.e2e.test/v2/ping')
})
