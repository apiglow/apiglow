import { test, expect } from '@playwright/test'
import {
  API_BASE,
  clickInDoc,
  clickNavOp,
  clipboardText,
  credentialsCard,
  editInDoc,
  expectResponded,
  gotoApp,
  isMobileLayout,
  mockApi,
  openTryItIfMobile,
  panelField,
  panelParam,
  send,
  tryIt,
} from './helpers.js'

test('credentials card shows the effective auth from the selected environment', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  const card = credentialsCard(page)
  await expect(card).toContainText('Ready')
  await expect(card).not.toHaveAttribute('open')
  await card.locator('summary').click()
  await expect(card).toHaveAttribute('open')
  await expect(card).toContainText('Bearer')
  await expect(card).toContainText('auth.bearerAuth')
  const field = card.locator('input[type="password"]')
  await expect(field).toHaveValue('e2e-bearer-token')
  await card.getByLabel('Show / hide value').click()
  await expect(card.locator('input[type="text"]')).toHaveValue('e2e-bearer-token')
  await expect(card).toContainText('From environment “e2e”')
})

test('filling a credential in the card saves it to the environment and injects it', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listOrders')
  const card = credentialsCard(page)
  await expect(card).toContainText('Setup required')
  await expect(card).toHaveAttribute('open')
  await expect(card).toContainText('missing')

  const field = card.locator('input[type="password"]')
  await field.fill('key-from-panel')
  await field.press('Enter')

  await expect(card).toContainText('Ready')
  await expect(card).not.toContainText('missing')

  await send(page)
  await expectResponded(page)
  expect(calls[0].headers['x-api-key']).toBe('key-from-panel')

  await gotoApp(page, '#/op/listOrders')
  await expect(credentialsCard(page)).toContainText('Ready')
})

test('http basic exposes two fields, only the password masked, and encodes them', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/getAccount')
  const card = credentialsCard(page)
  await expect(card).toContainText('auth.basicAuth.username')
  await expect(card).toContainText('auth.basicAuth.password')

  const username = card.locator('input[type="text"]')
  const password = card.locator('input[type="password"]')
  await username.fill('ada')
  await username.press('Enter')
  await password.fill('s3cret')
  await password.press('Enter')
  await expect(card).toContainText('Ready')

  await send(page)
  await expectResponded(page)
  expect(calls[0].headers.authorization).toBe(`Basic ${btoa('ada:s3cret')}`)
})

test('a credential typed in the card does not wipe the request being prepared', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listOrders')
  const card = credentialsCard(page)
  await tryIt(page).getByRole('button', { name: 'Add header' }).click()
  const name = tryIt(page).locator('input[aria-label="Header name"]').last()
  await name.fill('X-Trace')

  await card.locator('input[type="password"]').fill('key-from-panel')
  await card.locator('input[type="password"]').blur()

  await expect(card).toContainText('Ready')
  await expect(name).toHaveValue('X-Trace')
})

test('clicking an enum value in the doc fills the try-it field (doc → panel sync)', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  await clickInDoc(page, page.locator('#params button.badge', { hasText: 'sold' }))
  await expect(panelField(page, 'status')).toHaveValue('sold')
  await expect(
    tryIt(page).locator('.api-code-panel', { hasText: 'Request' }).locator('pre code').first(),
  ).toContainText('status=sold')
})

test('a long enum is collapsed to 7 chips behind a show-more toggle', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const row = page.locator('#params .api-param-row', {
    has: page.locator('code:text-is("breed")'),
  })
  const values = row.locator('.badge.font-mono')
  const toggle = row.getByRole('button', { name: '+5 more…' })

  await expect(values).toHaveCount(12)
  expect(await values.filter({ visible: true }).count()).toBe(7)
  await expect(row.getByRole('button', { name: '"shiba"' })).toBeHidden()

  await clickInDoc(page, toggle)
  await expect(row.getByRole('button', { name: '"shiba"' })).toBeVisible()
  expect(await values.filter({ visible: true }).count()).toBe(12)

  await clickInDoc(page, row.getByRole('button', { name: '"shiba"' }))
  await expect(panelField(page, 'breed')).toHaveValue('shiba')

  await clickInDoc(page, row.getByRole('button', { name: 'Show less' }))
  await expect(row.getByRole('button', { name: '"shiba"' })).toBeHidden()
})

test('a long enum becomes a filterable combobox in the try-it panel', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const field = panelField(page, 'breed')
  const list = page.locator('ul[role="listbox"]')
  await expect(field).toHaveAttribute('role', 'combobox')

  await field.click()
  await expect(list).toBeVisible()
  await expect(list.getByRole('option')).toHaveCount(12)

  await page.keyboard.type('ll')
  await expect(list.getByRole('option')).toHaveCount(2)
  await expect(list).toContainText('2 / 12')
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expect(field).toHaveValue('bulldog')

  await field.click()
  await expect(list.getByRole('option')).toHaveCount(12)
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue('bulldog')

  await field.click()
  await list.getByRole('option', { name: 'shiba' }).click()
  await expect(field).toHaveValue('shiba')

  const calls = await mockApi(page)
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].url).toContain('breed=shiba')
})

test('the combobox filters out nothing it cannot match, and Escape closes it', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const field = panelField(page, 'breed')
  const list = page.locator('ul[role="listbox"]')

  await field.click()
  await page.keyboard.type('zzz')
  await expect(list.getByRole('option')).toHaveCount(0)
  await expect(list).toContainText('No matching value')

  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(tryIt(page)).toBeVisible()
})

test('a value outside the enum is flagged, but a {{variable}} is not', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const field = panelField(page, 'breed')
  const docField = page.locator('main [aria-label="Try-it value for breed"]')

  await field.click()
  await page.keyboard.type('chihuahua')
  await expect(field).toHaveClass(/input-warning/)
  await expect(docField).toHaveClass(/input-warning/)

  await field.fill('{{breed}}')
  await expect(field).not.toHaveClass(/input-warning/)
  await expect(docField).not.toHaveClass(/input-warning/)

  await field.fill('husky')
  await expect(field).not.toHaveClass(/input-warning/)
  await expect(field).toHaveJSProperty('title', '')
})

test('typing in the panel mirrors into the doc inline field (panel → doc sync)', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  await panelField(page, 'limit').fill('5')
  await panelField(page, 'limit').blur()
  await expect(page.locator('main [aria-label="Try-it value for limit"]')).toHaveValue('5')
})

test('send performs the real request: auth header injected, response displayed, tabs work', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await panelField(page, 'status').selectOption('available')
  await send(page)

  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].method).toBe('GET')
  expect(calls[0].url).toBe(`${API_BASE}/v1/pets?status=available`)
  expect(calls[0].headers.authorization).toBe('Bearer e2e-bearer-token')

  const panel = tryIt(page)
  await expect(panel).toContainText('200')
  await expectResponded(page)
  await expect(panel).toContainText('Rex')
  await panel.getByRole('tab', { name: 'Raw' }).click()
  await expect(panel).toContainText('"name":"Rex"')
  await panel.getByRole('tab', { name: 'Headers' }).click()
  await expect(panel).toContainText(/\d+ header\(s\) received/)
})

test('a missing {{variable}} blocks the send with a clear message, nothing is sent', async ({
  page,
}) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await tryIt(page).getByRole('button', { name: 'Add header' }).click()
  await tryIt(page).locator('input[aria-label="Header name"]').last().fill('X-Broken')
  const value = tryIt(page)
    .locator('input[aria-label="Header name"]')
    .last()
    .locator('xpath=following-sibling::input[1]')
  await value.fill('{{nope}}')
  await expect(value).toHaveClass(/input-error/)
  await send(page)
  await expect(tryIt(page).getByRole('alert')).toContainText('Missing variables: nope')
  expect(calls.length).toBe(0)
})

test('an array query parameter edits as rows and goes out as repeated pairs', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  const tags = panelParam(page, 'tags')

  await expect(tags.locator('input')).toHaveCount(1)
  await tags.locator('input').first().fill('cat')
  await tags.getByRole('button', { name: '+ Add item' }).click()
  await tags.locator('input').nth(1).fill('dog')
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(new URL(calls[0].url).searchParams.getAll('tags')).toEqual(['cat', 'dog'])

  await tags.getByRole('button', { name: 'Remove item' }).first().click()
  await send(page)
  await expect.poll(() => calls.length).toBe(2)
  expect(new URL(calls[1].url).searchParams.getAll('tags')).toEqual(['dog'])
})

test('array parameter: the central doc edits the same rows as the panel', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const docRow = page.locator('#params .api-param-row', {
    has: page.locator('code:text-is("tags")'),
  })
  await editInDoc(page, async () => {
    await docRow.locator('input').first().fill('husky')
    await docRow.getByRole('button', { name: '+ Add item' }).click()
    await docRow.locator('input').nth(1).fill('shiba')
  })

  const panelInputs = panelParam(page, 'tags').locator('input')
  await expect(panelInputs).toHaveCount(2)
  await expect(panelInputs.first()).toHaveValue('husky')
  await expect(panelInputs.nth(1)).toHaveValue('shiba')
})

test('an object query parameter edits per property and spreads as deepObject', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  const owner = panelParam(page, 'owner')

  await expect(owner.locator('input')).toHaveCount(2)
  await expect(owner.locator('input').nth(1)).toHaveAttribute('placeholder', '2024-01-15')

  await owner.getByLabel('owner city').fill('Lyon')
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  const sent = new URL(calls[0].url).searchParams
  expect(sent.get('owner[city]')).toBe('Lyon')
  expect(sent.has('owner[since]')).toBe(false)

  const docRow = page.locator('#params .api-param-row', {
    has: page.locator('code:text-is("owner")'),
  })
  await editInDoc(page, () => docRow.getByLabel(/owner.*since/).fill('2024-03-01'))
  await expect(panelParam(page, 'owner').getByLabel('owner since')).toHaveValue('2024-03-01')
})

test('an enum field shows a value it cannot list instead of blanking it', async ({ page }) => {
  const payload = { v: 1, path: {}, query: { status: '{{who}}' }, headers: [] }
  const req = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  await gotoApp(page, `#/op/listPets?req=${req}`)

  await expect(panelField(page, 'status')).toHaveValue('{{who}}')
  await send(page)
  await expect(tryIt(page).getByRole('alert')).toContainText('Missing variables: who')
})

test('a required path parameter left empty blocks the send', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoApp(page, '#/op/getPet')
  await panelField(page, 'petId').fill('')
  await send(page)
  await expect(tryIt(page).getByRole('alert')).toContainText('Path parameter “petId” is required.')
  expect(calls.length).toBe(0)
  await panelField(page, 'petId').fill('42')
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].url).toBe(`${API_BASE}/v1/pets/42`)
})

test('body validation: prefilled example, invalid JSON and missing required field block', async ({
  page,
}) => {
  const calls = await mockApi(page, { status: 201, body: { id: 2, name: 'Bello' } })
  await gotoApp(page, '#/op/createPet')
  const body = tryIt(page).locator('textarea')
  await expect(body).toHaveValue(/"name"/)

  await body.fill('this is not json')
  await send(page)
  await expect(tryIt(page).getByRole('alert')).toContainText('Body is not valid JSON.')

  await body.fill('{"status": "sold"}')
  await send(page)
  await expect(tryIt(page).getByRole('alert')).toContainText('missing required field “name”')
  expect(calls.length).toBe(0)

  await body.fill('{"name": "Bello"}')
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].method).toBe('POST')
  expect(JSON.parse(calls[0].body)).toEqual({ name: 'Bello' })
  await expect(tryIt(page)).toContainText('201')
})

test('a free-form map and a tuple are editable as forms, not only as raw JSON', async ({
  page,
}) => {
  const calls = await mockApi(page, { status: 201, body: { id: 2, name: 'Bello' } })
  await gotoApp(page, '#/op/createPet')
  const body = tryIt(page).locator('textarea')
  const row = (name) =>
    page.locator('api-endpoint-doc .api-schema-row', {
      has: page.locator(`code:text-is("${name}")`),
    })

  const metadata = row('metadata')
  await editInDoc(page, async () => {
    await metadata.getByRole('button', { name: '+ Add key' }).click()
    await metadata.getByLabel('metadata key').fill('breed')
    await metadata.getByLabel('Try-it value for metadata').fill('husky')
  })
  await expect(body).toHaveValue(/"metadata": \{\s*"breed": "husky"/)

  const coords = row('coords')
  await expect(coords.getByRole('button', { name: '+ Add item' })).toHaveCount(0)
  const slots = coords.locator('input')
  await expect(slots).toHaveCount(2)
  await editInDoc(page, async () => {
    await slots.first().fill('48.85')
    await slots.nth(1).fill('2.35')
  })

  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(JSON.parse(calls[0].body)).toMatchObject({
    metadata: { breed: 'husky' },
    coords: [48.85, 2.35],
  })
})

test('a bare {{variable}} in the body keeps the doc fields in sync', async ({ page }) => {
  const docField = (name) =>
    page.locator(`api-endpoint-doc [aria-label="Try-it value for ${name}"]`)
  await gotoApp(page, '#/op/createPet')
  const body = tryIt(page).locator('textarea')

  await body.fill('{"name": "Rex", "age": {{petAge}}}')
  await expect(docField('name')).toHaveValue('Rex')
  await expect(docField('age')).toHaveValue('{{petAge}}')

  await editInDoc(page, () => docField('name').fill('Bella'))
  await expect(body).toHaveValue(/"name": "Bella"/)
  await expect(body).toHaveValue(/"age": \{\{petAge\}\}/)
})

test('live cURL preview reflects the resolved request and copies as-is', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const preview = tryIt(page).locator('.api-code-panel', { hasText: 'Request' })
  await expect(preview.locator('pre code').first()).toContainText(
    `curl -X GET '${API_BASE}/v1/pets'`,
  )
  await preview.locator('button[aria-label="Copy"]').click()
  const copied = await clipboardText(page)
  expect(copied).toContain('Bearer e2e-bearer-token')
})

test('the copy really reaches the system clipboard', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'only the chromium project grants clipboard-read')
  await gotoApp(page, '#/op/listPets')
  const preview = tryIt(page).locator('.api-code-panel', { hasText: 'Request' })
  await preview.locator('button[aria-label="Copy"]').click()
  const real = await page.evaluate(() => navigator.clipboard.readText())
  expect(real).toContain(`curl -X GET '${API_BASE}/v1/pets'`)
})

test('snippet language switch: read-only Python snippet, copy follows, choice persists after reload', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  const preview = tryIt(page).locator('.api-code-panel', { hasText: 'Request' })
  const langRow = tryIt(page).getByRole('group', { name: 'Language' })
  await expect(langRow.getByRole('button', { name: 'cURL', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await langRow.getByRole('button', { name: 'Python (requests)' }).click()
  await expect(preview.locator('pre code').first()).toContainText('import requests')
  await expect(preview.locator('pre code').first()).toContainText('requests.get(')
  await preview.locator('button[aria-label="Copy"]').click()
  expect(await clipboardText(page)).toContain('import requests')
  await page.reload()
  await expect(preview.locator('pre code').first()).toContainText('import requests')
})

test('every language of the row renders its own snippet', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const preview = tryIt(page).locator('.api-code-panel', { hasText: 'Request' })
  const langRow = tryIt(page).getByRole('group', { name: 'Language' })
  const marks = [
    ['JavaScript (fetch)', 'await fetch('],
    ['Node.js (axios)', "import axios from 'axios'"],
    ['PHP (cURL)', 'curl_init('],
    ['Ruby (net/http)', 'Net::HTTP::Get.new(uri)'],
    ['Java (HttpClient)', 'HttpRequest.newBuilder()'],
    ['C# (HttpClient)', 'new HttpRequestMessage(HttpMethod.Get'],
    ['Go', 'http.NewRequest('],
    ['HTTPie', 'http GET '],
  ]
  for (const [name, expected] of marks) {
    await langRow.getByRole('button', { name, exact: true }).click()
    await expect(preview.locator('pre code').first()).toContainText(expected)
    await expect(preview.locator('pre code .hljs-string').first()).toBeVisible()
  }
})

test('a language switch keeps the response and the typed request', async ({ page }) => {
  await mockApi(page, { body: [{ id: 7, name: 'Milou' }] })
  await gotoApp(page, '#/op/listPets')
  const langRow = tryIt(page).getByRole('group', { name: 'Language' })
  await langRow.getByRole('button', { name: 'Python (requests)' }).click()
  await panelField(page, 'breed').fill('corgi')
  await send(page)
  await expect(tryIt(page)).toContainText('Milou')

  await langRow.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(tryIt(page)).toContainText('Milou')
  await expect(panelField(page, 'breed')).toHaveValue('corgi')
  await expect(langRow.getByRole('button', { name: 'Go', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(langRow.getByRole('button', { name: 'Python (requests)' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})

test('response examples are browsable per status code before any send', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  const panel = tryIt(page).locator('.api-code-panel', { hasText: 'Response' })
  await expect(panel).toContainText('Example')
  await panel.getByRole('button', { name: '401' }).click()
  await expect(panel).toContainText('Missing bearer token')
  await expect(page.locator('section#responses [role="tab"]', { hasText: '401' })).toHaveClass(
    /tab-active/,
  )
  await panel.getByRole('button', { name: '200' }).click()
  await expect(panel).toContainText('Rex')
  await expect(page.locator('section#responses [role="tab"]', { hasText: '200' })).toHaveClass(
    /tab-active/,
  )
  await clickInDoc(page, page.locator('section#responses [role="tab"]', { hasText: '401' }))
  await expect(panel).toContainText('Missing bearer token')
  await expect(panel.getByRole('button', { name: '401' })).toHaveAttribute('aria-pressed', 'true')
})

test('the schema-derived example stays reachable after a send, and back', async ({ page }) => {
  await mockApi(page, { body: [{ id: 7, name: 'Milou' }] })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  const panel = tryIt(page).locator('.api-code-panel', { hasText: 'Response' })
  await expect(panel).toContainText('Milou')

  await panel.getByRole('button', { name: 'Example response' }).click()
  await expect(panel).toContainText('Rex')
  await expect(panel).not.toContainText('Milou')

  await panel.getByRole('button', { name: 'Actual response' }).click()
  await expect(panel).toContainText('Milou')
})

test('an unreachable API offers the schema-derived example', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  await send(page)
  const response = tryIt(page).locator('div').filter({ hasText: 'Request failed' }).first()
  await expect(response).toBeVisible()
  await tryIt(page).getByRole('button', { name: 'Example response' }).click()
  await expect(tryIt(page).locator('.api-code-panel', { hasText: 'Response' })).toContainText('Rex')
})

const INSIGHT_HEADERS = {
  'ratelimit-limit': '100',
  'ratelimit-remaining': '7',
  'ratelimit-reset': '30',
  link: `<${API_BASE}/v1/pets?page=2>; rel="next", <${API_BASE}/v1/pets?page=1>; rel="first"`,
  etag: 'W/"pets-p1"',
  'x-request-id': 'req-42',
}

function mockPagedApi(page) {
  return mockApi(page, (request) => {
    if (request.headers()['if-none-match']) return { status: 304, headers: INSIGHT_HEADERS }
    const second = new URL(request.url()).searchParams.get('page') === '2'
    return {
      headers: INSIGHT_HEADERS,
      body: second ? [{ id: 2, name: 'Idefix' }] : [{ id: 1, name: 'Rex' }],
    }
  })
}

const strip = (page) => tryIt(page).locator('[data-insight-strip]')

test('the insight strip reads what the response headers say', async ({ page }) => {
  await mockPagedApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(strip(page)).toContainText('Rate limit 7/100 left')
  await expect(strip(page)).toContainText('resets in')
  await expect(strip(page)).toContainText('Page links next · first')
  await expect(strip(page)).toContainText('ETag W/"pets-p1"')
  await expect(strip(page)).toContainText('x-request-id req-42')
  await expect(strip(page).getByRole('button', { name: 'Next page' })).toBeVisible()
  await expect(strip(page).getByRole('button', { name: 'First page' })).toHaveCount(0)
})

test('a response with none of the recognized headers shows no strip', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expectResponded(page)
  await expect(strip(page)).toHaveCount(0)
})

test('following the next link sends the server’s own URL and logs an ordinary entry', async ({
  page,
}) => {
  const calls = await mockPagedApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(tryIt(page).locator('.api-code-panel', { hasText: 'Response' })).toContainText('Rex')

  await strip(page).getByRole('button', { name: 'Next page' }).click()
  await expect(tryIt(page).locator('.api-code-panel', { hasText: 'Response' })).toContainText(
    'Idefix',
  )
  await expect.poll(() => calls.at(-1)?.url).toBe(`${API_BASE}/v1/pets?page=2`)
  await expect(tryIt(page)).toContainText('Calls · 2')
})

test('conditional replay sends the validator and gets the 304 it is for', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'Playwright cannot fulfill a 304 on WebKit')
  const calls = await mockPagedApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await strip(page).getByRole('button', { name: 'Conditional replay' }).click()
  await expect(tryIt(page).locator('.api-code-panel', { hasText: 'Response' })).toContainText('304')
  await expect.poll(() => calls.at(-1)?.headers['if-none-match']).toBe('W/"pets-p1"')
})

test('an unreachable server is diagnosed as such, next to the raw error', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  await send(page)
  const response = tryIt(page).locator('.api-response-view')
  await expect(response).toContainText('Most likely: the server is unreachable')
  await expect(response).toContainText('Request failed at network level')
  await expect(response).toContainText(/TypeError: \S/)
  await expect(response).not.toContainText('Typical causes')
})

test('response copy button copies only the visible content, per active tab', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  await send(page)
  const mock = tryIt(page).locator('.api-code-panel', { hasText: 'Response' })
  await expect(mock).toContainText('200')
  await mock.locator('button[aria-label="Copy"]').click()
  let copied = await clipboardText(page)
  expect(copied.trim().startsWith('[')).toBe(true)
  expect(copied).toContain('"Rex"')
  expect(copied).not.toContain('curl')
  await mock.getByRole('tab', { name: 'Headers' }).click()
  await mock.locator('button[aria-label="Copy"]').click()
  copied = await clipboardText(page)
  expect(copied).toContain('content-type: application/json')
  expect(copied).not.toContain('Rex')
})

test('CORS proxy toggle routes the request through the configured template', async ({ page }) => {
  const proxied = []
  await page.route('https://proxy.e2e.test/**', async (route) => {
    proxied.push(route.request().url())
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      contentType: 'application/json',
      body: '[]',
    })
  })
  await gotoApp(page, '#/op/listPets')
  await tryIt(page)
    .locator('label', { hasText: 'Route through CORS proxy' })
    .locator('input.toggle')
    .check()
  await send(page)
  await expect.poll(() => proxied.length).toBeGreaterThan(0)
  expect(proxied.at(-1)).toBe(
    `https://proxy.e2e.test/?url=${encodeURIComponent(`${API_BASE}/v1/pets`)}`,
  )
})

test('the send meter times the flight, splits server time when exposed, then fades out', async ({
  page,
}) => {
  await mockApi(page, { delayMs: 700, headers: { 'server-timing': 'db;dur=40, total;dur=300' } })
  await gotoApp(page, '#/op/listPets')
  const meter = tryIt(page).locator('.api-send-meter')

  await expect(meter).toHaveCSS('opacity', '0')
  await expect(meter.locator('.api-send-phases')).toBeEmpty()

  await send(page)
  await expect(meter).toHaveClass(/is-live/)
  await expect(meter.locator('.api-send-rail')).toHaveClass(/is-waiting/)

  await expectResponded(page)
  await expect(meter.locator('.api-send-phases')).toContainText('srv 300')
  await expect(meter.locator('.api-send-total')).toContainText(/\d+ ms/)

  // Long enough for a fade-out to show: the figures must stay until the next send.
  await page.waitForTimeout(1500)
  await expect(meter).toHaveClass(/is-live/)
  await expect(meter.locator('.api-send-phases')).toContainText('srv 300')
})

test('the send meter total and the response duration are the same measure', async ({ page }) => {
  await mockApi(page, { delayMs: 200 })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expectResponded(page)

  const meterText = await tryIt(page).locator('.api-send-total').textContent()
  const responseText = await tryIt(page)
    .locator('.api-response-view .api-code-panel')
    .first()
    .textContent()
  const ms = (text) => Number(/(\d+)\s*ms/.exec(text)?.[1])

  expect(ms(meterText)).toBeGreaterThanOrEqual(200)
  expect(ms(responseText)).toBe(ms(meterText))
})

test('the status pill flashes when a response lands, and only then', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, '#/op/listPets')
  const flash = tryIt(page).locator('.api-code-panel .api-status-flash')

  await page.evaluate(() => {
    const panel = document.querySelector('api-try-it-panel')
    window.__railDoneAtFlash = null
    new MutationObserver(() => {
      if (window.__railDoneAtFlash !== null || !panel.querySelector('.api-status-flash')) return
      window.__railDoneAtFlash = panel.querySelector('.api-send-rail').classList.contains('is-done')
    }).observe(panel, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    })
  })

  await send(page)
  await expectResponded(page)
  await expect(flash).toHaveCount(1)
  expect(await page.evaluate(() => window.__railDoneAtFlash)).toBe(true)
  await expect(flash).toContainText('200')

  await tryIt(page).getByRole('button', { name: 'Example response' }).click()
  await tryIt(page).getByRole('button', { name: 'Actual response' }).click()
  await expect(tryIt(page).locator('.api-code-panel').last()).toContainText('200')
  await expect(flash).toHaveCount(0)

  const runs = tryIt(page).locator('details[data-run-selector]')
  await runs.locator('summary').click()
  await runs.locator('.dropdown-content li button').first().click()
  await expect(tryIt(page).locator('.api-code-panel').last()).toContainText('Archived call')
  await expect(flash).toHaveCount(0)
})

test('a network failure turns the send meter red instead of completing it', async ({ page }) => {
  await page.route(`${API_BASE}/**`, (r) => r.abort('failed'))
  await gotoApp(page, '#/op/listPets')
  await send(page)
  const rail = tryIt(page).locator('.api-send-rail')
  await expect(rail).toHaveClass(/is-error/)
  await expect(rail).not.toHaveClass(/is-returning/)
})

test('a reachable server that refuses the send is diagnosed as CORS, proxy named', async ({
  page,
}) => {
  // Staged as aborted requests: Playwright adds CORS headers to a fulfilled response that has
  // none. Only the probe, sent without authorization, gets an answer.
  await page.route(`${API_BASE}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.abort('failed')
    const headers = await request.allHeaders()
    if (headers.authorization) return route.abort('failed')
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(tryIt(page)).toContainText('Request failed at network level')
  await expect(tryIt(page)).toContainText('Most likely: blocked by CORS')
  await expect(tryIt(page)).toContainText('enable “Route through CORS proxy” and retry')
})

// Browsers reject a wildcard `Access-Control-Allow-Origin` only for a credentialed fetch: that is
// what tells the two modes apart.
const CREDENTIALS_PAGE = '/tests/e2e/fixtures/app-credentials.html'

async function sendAgainst(page, fixture, { credentialedCors }) {
  await page.route(`${API_BASE}/**`, async (route) => {
    const req = route.request()
    const origin = (await req.allHeaders()).origin ?? '*'
    const cors = credentialedCors
      ? {
          'access-control-allow-origin': origin,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': 'authorization, content-type',
        }
      : { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    await route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: '[]',
    })
  })
  await page.goto(`${fixture}#/op/listPets`)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  await openTryItIfMobile(page)
  await send(page)
}

test('the default requestCredentials leaves a wildcard-CORS API usable', async ({ page }) => {
  await sendAgainst(page, '/tests/e2e/fixtures/app.html', { credentialedCors: false })
  await expectResponded(page)
})

test('requestCredentials "include" reaches fetch — the browser enforces credentialed CORS', async ({
  page,
}) => {
  await sendAgainst(page, CREDENTIALS_PAGE, { credentialedCors: false })
  await expect(tryIt(page)).toContainText('no HTTP response was received')

  await page.unrouteAll()
  await sendAgainst(page, CREDENTIALS_PAGE, { credentialedCors: true })
  await expectResponded(page)
})

const headerNames = (target) =>
  tryIt(target)
    .locator('input[aria-label="Header name"]')
    .evaluateAll((els) => els.map((el) => el.value))
const headerValues = (target) =>
  tryIt(target)
    .locator('input[aria-label="Header value"]')
    .evaluateAll((els) => els.map((el) => el.value))

test('a header typed once follows the user to another operation and across a reload', async ({
  page,
}) => {
  await gotoApp(page, '#/op/listPets')
  await tryIt(page).getByRole('button', { name: 'Add header' }).click()
  await tryIt(page).locator('input[aria-label="Header name"]').last().fill('X-Tenant')
  await tryIt(page).locator('input[aria-label="Header value"]').last().fill('acme')
  await tryIt(page).locator('input[aria-label="Header value"]').last().blur()

  await clickNavOp(page, 'createPet')
  await expect.poll(() => headerNames(page)).toContain('X-Tenant')
  await expect.poll(() => headerValues(page)).toContain('acme')

  await gotoApp(page, '#/op/getPet')
  await expect.poll(() => headerValues(page)).toContain('acme')

  const valueField = tryIt(page)
    .locator('input[aria-label="Header value"]')
    .filter({ hasNot: page.locator('[hidden]') })
  const index = (await headerValues(page)).indexOf('acme')
  await valueField.nth(index).fill('')
  await valueField.nth(index).blur()
  await gotoApp(page, '#/op/listPets')
  await expect.poll(() => headerValues(page)).not.toContain('acme')
})

test('a resized nav column keeps its width across a reload', async ({ page }) => {
  test.skip(isMobileLayout(page), 'no resizable column below lg — the nav is a drawer')
  await gotoApp(page)
  const aside = page.locator('aside.api-drawer')
  const startWidth = (await aside.boundingBox()).width
  const handle = page.locator('.cursor-col-resize').first()
  const box = await handle.boundingBox()

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const dragged = (await aside.boundingBox()).width
  expect(dragged).toBeGreaterThan(startWidth + 40)

  await gotoApp(page)
  expect((await aside.boundingBox()).width).toBeCloseTo(dragged, 0)
})

test('an in-flight send can be canceled, and the panel recovers', async ({ page }) => {
  await mockApi(page, { delayMs: 30_000 })
  await gotoApp(page, '#/op/listPets')
  await openTryItIfMobile(page)

  const cancel = tryIt(page).getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeHidden()
  await send(page)
  await expect(cancel).toBeVisible()
  await cancel.click()

  await expect(tryIt(page)).toContainText('Request canceled')
  await expect(cancel).toBeHidden()
  await expect(tryIt(page).locator('.api-response-view')).not.toContainText('Most likely')
  await expect(tryIt(page).getByRole('button', { name: 'Send' })).toBeEnabled()
})
