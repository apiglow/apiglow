import { expect, test } from '@playwright/test'
import {
  clickNavOp,
  credentialsCard as credCard,
  gotoApp,
  openTryItIfMobile,
  tryIt,
} from './helpers.js'

const AUTH_BASE = 'https://auth.e2e.test'
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers': '*',
}

function redirectTo(route, href) {
  return route.fulfill({
    status: 200,
    headers: CORS,
    contentType: 'text/html',
    body: `<!doctype html><script>location.replace(${JSON.stringify(href)})</script>`,
  })
}

function mockTokenEndpoint(page, respond = {}) {
  const calls = []
  page.route(`${AUTH_BASE}/token`, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    calls.push(Object.fromEntries(new URLSearchParams(route.request().postData() ?? '')))
    await route.fulfill({
      status: respond.status ?? 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify(
        respond.body ?? { access_token: 'e2e-access-token', token_type: 'Bearer' },
      ),
    })
  })
  return calls
}

function mockAuthorizeEndpoint(page, { error } = {}) {
  const requests = []
  page.route(`${AUTH_BASE}/authorize*`, async (route) => {
    const url = new URL(route.request().url())
    requests.push(url)
    const redirect = new URL(url.searchParams.get('redirect_uri'))
    if (error) {
      redirect.searchParams.set('error', error)
      redirect.searchParams.set('error_description', 'user refused')
    } else {
      redirect.searchParams.set('code', 'e2e-auth-code')
    }
    redirect.searchParams.set('state', url.searchParams.get('state'))
    await redirectTo(route, redirect.href)
  })
  return requests
}

test('authorization code + PKCE: redirect, code exchange, token stored in the env', async ({
  page,
}) => {
  const authorizeRequests = mockAuthorizeEndpoint(page)
  const tokenCalls = mockTokenEndpoint(page)
  await gotoApp(page)
  await clickNavOp(page, 'createOrder')

  const card = credCard(page)
  await expect(card).toContainText('OAuth 2.0')
  await expect(card.getByLabel('Client ID')).toHaveValue('e2e-client-id')
  const writeScope = card.locator('label', { hasText: 'write:orders' }).locator('input')
  await expect(writeScope).toBeChecked()
  await expect(card.locator('label', { hasText: 'read:orders' }).locator('input')).not.toBeChecked()

  await card.getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('.toast .alert-success')).toContainText('saved in environment “e2e”')
  await openTryItIfMobile(page)
  expect(new URL(page.url()).searchParams.has('code')).toBe(false)
  expect(page.url()).toContain('#/op/createOrder')

  expect(authorizeRequests).toHaveLength(1)
  const authorize = authorizeRequests[0]
  expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
  expect(authorize.searchParams.get('code_challenge')).toBeTruthy()
  expect(authorize.searchParams.get('scope')).toBe('write:orders')

  expect(tokenCalls).toHaveLength(1)
  expect(tokenCalls[0]).toMatchObject({
    grant_type: 'authorization_code',
    code: 'e2e-auth-code',
    client_id: 'e2e-client-id',
  })
  expect(tokenCalls[0].code_verifier).toBeTruthy()
  expect(tokenCalls[0].client_secret).toBeUndefined()

  const card2 = credCard(page)
  await expect(card2).toContainText('Ready')
  await expect(card2).not.toHaveAttribute('open')
  await card2.locator('summary').click()
  await expect(card2).toContainText('auth.oauth2Auth')
  await expect(card2.locator('input[type="password"]').first()).toHaveValue('e2e-access-token')
  await openTryItIfMobile(page)
  await expect(tryIt(page)).toContainText('Authorization: Bearer e2e-access-token')
})

test('client credentials: direct POST with secret, token stored without redirect', async ({
  page,
}) => {
  const tokenCalls = mockTokenEndpoint(page)
  await gotoApp(page, '#/op/createOrder')

  const card = credCard(page)
  await card.getByLabel('OAuth flow').selectOption('clientCredentials')
  await card.getByLabel('Client secret').fill('shh-secret')
  await card.getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('.toast .alert-success')).toContainText('saved in environment “e2e”')
  await openTryItIfMobile(page)
  expect(tokenCalls).toHaveLength(1)
  expect(tokenCalls[0]).toMatchObject({
    grant_type: 'client_credentials',
    client_id: 'e2e-client-id',
    client_secret: 'shh-secret',
  })
  expect(page.url()).toContain('#/op/createOrder')
  await expect(credCard(page)).toContainText('Ready')
  await expect(credCard(page)).not.toHaveAttribute('open')
  await expect(tryIt(page)).toContainText('Authorization: Bearer e2e-access-token')
})

test('with no environment declared, getting a token creates the one it lands in', async ({
  page,
}) => {
  const tokenCalls = mockTokenEndpoint(page)
  await page.goto('/tests/e2e/fixtures/app-no-env.html#/op/createOrder')
  await openTryItIfMobile(page)

  const card = credCard(page)
  const button = card.getByRole('button', { name: 'Get a token' })
  await expect(button).toBeEnabled()
  await card.getByLabel('OAuth flow').selectOption('clientCredentials')
  await card.getByLabel('Client ID').fill('no-env-client')
  await card.getByLabel('Client secret').fill('shh-secret')
  await button.click()

  await expect(page.locator('.toast .alert-success')).toContainText(
    'saved in environment “Environment 1”',
  )
  await openTryItIfMobile(page)
  expect(tokenCalls).toHaveLength(1)
  expect(tokenCalls[0]).toMatchObject({
    grant_type: 'client_credentials',
    client_id: 'no-env-client',
    client_secret: 'shh-secret',
  })
  await expect(tryIt(page)).toContainText('Authorization: Bearer e2e-access-token')
})

test('a token whose environment vanished mid-flight still lands somewhere', async ({ page }) => {
  const tokenCalls = mockTokenEndpoint(page)
  page.route(`${AUTH_BASE}/authorize*`, async (route) => {
    const url = new URL(route.request().url())
    const back = new URL(url.searchParams.get('redirect_uri'))
    back.searchParams.set('code', 'e2e-auth-code')
    back.searchParams.set('state', url.searchParams.get('state'))
    const relay = new URL('/tests/e2e/fixtures/oauth-relay.html', back.origin)
    relay.searchParams.set('drop', 'environments')
    relay.searchParams.set('to', back.href)
    await redirectTo(route, relay.href)
  })

  await page.goto('/tests/e2e/fixtures/app-no-env.html#/op/createOrder')
  await openTryItIfMobile(page)
  const card = credCard(page)
  await card.getByLabel('Client ID').fill('no-env-client')
  await card.getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('.toast .alert-success')).toContainText(
    'saved in environment “Environment 1”',
  )
  expect(tokenCalls).toHaveLength(1)
  await openTryItIfMobile(page)
  await expect(tryIt(page)).toContainText('Authorization: Bearer e2e-access-token')
})

test('denied authorization surfaces an error toast, no token written', async ({ page }) => {
  mockAuthorizeEndpoint(page, { error: 'access_denied' })
  const tokenCalls = mockTokenEndpoint(page)
  await gotoApp(page, '#/op/createOrder')

  await credCard(page).getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('.toast .alert-error')).toContainText('Authorization refused')
  await expect(page.locator('.toast .alert-error')).toContainText('user refused')
  expect(tokenCalls).toHaveLength(0)
  await expect(credCard(page)).toContainText('missing')
})

const MULTI_PAGE = '/tests/e2e/fixtures/app-multi.html'

test('the token returns to the spec that started the login, not the selected one', async ({
  page,
}) => {
  const tokenCalls = mockTokenEndpoint(page)
  page.route(`${AUTH_BASE}/authorize*`, async (route) => {
    const url = new URL(route.request().url())
    const back = new URL(url.searchParams.get('redirect_uri'))
    back.searchParams.set('code', 'e2e-auth-code')
    back.searchParams.set('state', url.searchParams.get('state'))
    const relay = new URL('/tests/e2e/fixtures/oauth-relay.html', back.origin)
    relay.searchParams.set('select', 'billing')
    relay.searchParams.set('to', back.href)
    await redirectTo(route, relay.href)
  })

  await page.goto(`${MULTI_PAGE}#/s/pets/op/createOrder`)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  await openTryItIfMobile(page)
  const card = credCard(page)
  await card.getByLabel('Client ID').fill('e2e-client-id')
  await card.getByRole('button', { name: 'Get a token' }).click()

  await expect(page.locator('.toast .alert-success')).toContainText('saved in environment “e2e”')
  expect(tokenCalls).toHaveLength(1)
  expect(page.url()).toContain('#/s/pets/op/createOrder')
  await openTryItIfMobile(page)
  await expect(tryIt(page)).toContainText('Authorization: Bearer e2e-access-token')
})
