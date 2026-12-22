import { expect, test } from '@playwright/test'
import {
  decodeSetupLink,
  defaultSetupSelection,
  encodeSetupLink,
} from '../../src/env/setup-link.js'
import {
  APP_PAGE,
  activeEnvName,
  clickNavOp,
  clipboardText,
  envOptions,
  gotoFixture,
  mockApi,
  openEnvManager,
  openEnvSwitcher,
  openHistory,
  send,
  tryIt,
} from './helpers.js'

const MULTI_PAGE = '/tests/e2e/fixtures/app-multi.html'

function link(env, { specId, secrets = false } = {}) {
  const selection = defaultSetupSelection(env)
  if (secrets) for (const name of Object.keys(selection.variables)) selection.variables[name] = true
  return encodeSetupLink(env, selection, { specId })
}

const setupUrl = (fixture, encoded, route = '#/') => `${fixture}${route}?setup=${encoded}`

const dialog = (page) => page.locator('env-setup-dialog .modal-box')
const openDialogs = (page) => page.locator('env-setup-dialog dialog[open]')
const row = (page, name) => dialog(page).locator(`[data-setup-name="${name}"]`)

const storedEnvs = (page, key = 'apidoc:environments') =>
  page.evaluate((k) => JSON.parse(window.localStorage.getItem(k) ?? 'null'), key)

const STAGING = {
  name: 'Staging',
  baseUrl: 'https://api.e2e.test/staging',
  color: 'amber',
  variables: [
    { name: 'auth.bearerAuth', value: 'lead-dev-token', sensitive: true },
    { name: 'tenant', value: 'acme', sensitive: false },
  ],
  defaultHeaders: [{ name: 'X-Tenant', value: 'acme' }],
}

test('the payload is off the URL before anything is rendered, and applying creates the environment', async ({
  page,
}) => {
  await gotoFixture(page, setupUrl(APP_PAGE, link(STAGING)))
  expect(page.url()).not.toContain('setup=')
  expect(page.url()).toContain('#/')

  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page)).toContainText('Creates the environment “Staging”')
  await expect(row(page, 'auth.bearerAuth')).toContainText('created')
  await expect(row(page, 'tenant')).toContainText('acme')
  await expect(row(page, 'X-Tenant')).toContainText('created')
  expect((await storedEnvs(page)).some((env) => env.name === 'Staging')).toBe(false)

  await dialog(page).locator('[data-setup-apply]').click()
  await expect(dialog(page)).not.toBeVisible()
  await expect(page.locator('.toast')).toContainText('Staging')
  await expect(activeEnvName(page)).toHaveText('Staging')

  const stored = await storedEnvs(page)
  const created = stored.find((env) => env.name === 'Staging')
  expect(created.baseUrl).toBe('https://api.e2e.test/staging')
  expect(created.color).toBe('amber')
  expect(created.defaultHeaders).toEqual([{ name: 'X-Tenant', value: 'acme' }])
  expect(created.variables).toEqual([
    { name: 'auth.bearerAuth', value: '', sensitive: true },
    { name: 'tenant', value: 'acme', sensitive: false },
  ])
  await page.reload()
  await expect(activeEnvName(page)).toHaveText('Staging')
})

test('cancelling writes nothing, and the URL stays clean', async ({ page }) => {
  await gotoFixture(page, setupUrl(APP_PAGE, link(STAGING)))
  await expect(dialog(page)).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog(page)).not.toBeVisible()

  expect(page.url()).not.toContain('setup=')
  expect((await storedEnvs(page)).some((env) => env.name === 'Staging')).toBe(false)
  await openEnvSwitcher(page)
  await expect(envOptions(page)).toHaveCount(1)
})

test('a skeleton link never overwrites a token a teammate already pasted', async ({ page }) => {
  const skeleton = {
    name: 'e2e',
    baseUrl: '',
    variables: [
      { name: 'auth.bearerAuth', value: 'lead-dev-token', sensitive: true },
      { name: 'tenant', value: 'acme', sensitive: false },
    ],
    defaultHeaders: [],
  }
  await gotoFixture(page, setupUrl(APP_PAGE, link(skeleton)))
  await expect(dialog(page)).toContainText('Updates the environment “e2e”')
  await expect(row(page, 'auth.bearerAuth')).toContainText('kept')
  await expect(row(page, 'tenant')).toContainText('created')

  await dialog(page).locator('[data-setup-apply]').click()
  const stored = await storedEnvs(page)
  const env = stored.find((e) => e.name === 'e2e')
  const byName = Object.fromEntries(env.variables.map((v) => [v.name, v]))
  expect(byName['auth.bearerAuth'].value).toBe('e2e-bearer-token')
  expect(byName.tenant).toEqual({ name: 'tenant', value: 'acme', sensitive: false })
  expect(byName.secret.value).toBe('sh-456-secret')
  expect(stored.filter((e) => e.name === 'e2e')).toHaveLength(1)
})

test('a shared secret is masked in the preview and never lands in the page', async ({ page }) => {
  const withSecret = {
    name: 'Shared',
    baseUrl: '',
    variables: [{ name: 'auth.bearerAuth', value: 'super-secret-token', sensitive: true }],
    defaultHeaders: [],
  }
  await gotoFixture(page, setupUrl(APP_PAGE, link(withSecret, { secrets: true })))
  await expect(row(page, 'auth.bearerAuth')).toContainText('••••')
  expect(await page.content()).not.toContain('super-secret-token')

  await dialog(page).locator('[data-setup-apply]').click()
  const created = (await storedEnvs(page)).find((env) => env.name === 'Shared')
  expect(created.variables).toEqual([
    { name: 'auth.bearerAuth', value: 'super-secret-token', sensitive: true },
  ])
})

test('an unreadable link is refused by a toast, and the route it rode on still renders', async ({
  page,
}) => {
  await gotoFixture(page, `${APP_PAGE}#/op/listPets?setup=not-a-real-payload`)
  await expect(page.locator('.toast')).toContainText('unreadable')
  await expect(openDialogs(page)).toHaveCount(0)
  await expect(page.locator('main h1')).toBeVisible()
  expect(page.url()).toContain('#/op/listPets')
  expect(page.url()).not.toContain('setup=')
})

test('a link meant for another spec is refused by name, and touches neither', async ({ page }) => {
  const encoded = link({ ...STAGING, name: 'Billing staging' }, { specId: 'billing' })
  await gotoFixture(page, setupUrl(MULTI_PAGE, encoded))
  const toast = page.locator('.toast')
  await expect(toast).toContainText('billing')
  await expect(toast).toContainText('pets')
  await expect(openDialogs(page)).toHaveCount(0)
  expect(await storedEnvs(page, 'apidoc:billing:environments')).toBeNull()
  const pets = await storedEnvs(page, 'apidoc:pets:environments')
  expect(pets.some((env) => env.name === 'Billing staging')).toBe(false)
})

test('the manager shares an environment as a link, secrets unchecked by default', async ({
  page,
}) => {
  await gotoFixture(page, APP_PAGE)
  await openEnvManager(page)
  await page.locator('env-manager [data-env-share]').click()

  const share = page.locator('env-share-dialog .modal-box')
  await expect(share).toContainText('Share “e2e” as a setup link')
  await expect(share.locator('[data-setup-pick="auth.bearerAuth"]')).not.toBeChecked()
  await expect(share.locator('[data-setup-pick="secret"]')).not.toBeChecked()
  await expect(share.locator('[data-setup-pick="token"]')).toBeChecked()
  await expect(share.locator('[data-setup-secret-warning]')).toBeHidden()

  const link = share.locator('[data-setup-link]')
  const skeleton = await link.inputValue()
  expect(skeleton).not.toContain('e2e-bearer-token')
  expect(skeleton.indexOf('#')).toBeLessThan(skeleton.indexOf('?setup='))
  await expect(share).toContainText('characters.')

  await share.locator('[data-setup-pick="auth.bearerAuth"]').check()
  await expect(share.locator('[data-setup-secret-warning]')).toBeVisible()
  await expect(share.locator('[data-setup-secret-warning]')).toContainText('holds that credential')
  expect(await link.inputValue()).not.toBe(skeleton)
})

test('a link generated by the manager opens and applies in another browser', async ({
  page,
  context,
}) => {
  await gotoFixture(page, APP_PAGE)
  await openEnvManager(page)
  await page.locator('env-manager [data-env-share]').click()
  const share = page.locator('env-share-dialog .modal-box')
  await share.locator('[data-setup-pick="auth.bearerAuth"]').check()
  await share.locator('[data-setup-copy]').click()
  const copied = await clipboardText(page)
  expect(copied).toContain('?setup=')

  const other = await context.browser().newContext()
  const fresh = await other.newPage()
  await gotoFixture(fresh, new URL(copied).hash ? copied.replace(/^https?:\/\/[^/]+/, '') : copied)
  await expect(fresh.locator('env-setup-dialog .modal-box')).toBeVisible()
  await fresh.locator('env-setup-dialog [data-setup-apply]').click()

  const stored = await storedEnvs(fresh)
  const env = stored.find((e) => e.name === 'e2e')
  const byName = Object.fromEntries(env.variables.map((v) => [v.name, v]))
  expect(env.baseUrl).toBe('https://api.e2e.test/v1')
  expect(byName['auth.bearerAuth']).toEqual({
    name: 'auth.bearerAuth',
    value: 'e2e-bearer-token',
    sensitive: true,
  })
  expect(byName.token.value).toBe('tok-123')
  const payload = decodeSetupLink(new URL(copied).hash.split('?setup=')[1])
  expect(payload.env.variables.find((v) => v.name === 'secret').value).toBe('')
  expect(byName.secret.value).toBe('sh-456-secret')
  await other.close()
})

const builder = (page) => page.locator('env-setup-builder .modal-box')

async function fillBuilder(page, { carrySecret = false } = {}) {
  const field = (name) => builder(page).locator(`[data-setup-field="${name}"]`)
  await field('envName').fill('Team staging')
  await field('baseUrl').fill('https://api.e2e.test/staging')
  await builder(page).locator('[data-setup-add-row="variable"]').click()
  const variable = builder(page).locator('[data-setup-row="variable"]').first()
  await variable.locator('[data-setup-field="name"]').fill('auth.bearerAuth')
  await variable.locator('[data-setup-sensitive]').check()
  await variable.locator('[data-setup-field="value"]').fill('lead-dev-token')
  if (carrySecret) await variable.locator('[data-setup-carry]').check()
  await builder(page).locator('[data-setup-add-row="header"]').click()
  const header = builder(page).locator('[data-setup-row="header"]').first()
  await header.locator('[data-setup-field="name"]').fill('X-Tenant')
  await header.locator('[data-setup-field="value"]').fill('acme')
}

test('the builder produces a fragment link from a form, without an environment', async ({
  page,
}) => {
  await gotoFixture(page, APP_PAGE)
  const before = await storedEnvs(page)
  await page.locator('[data-setup-builder-open]').click()
  await expect(builder(page)).toBeVisible()
  await expect(builder(page).locator('[data-setup-builder-errors]')).toBeVisible()
  await expect(builder(page).locator('[data-setup-link]')).toHaveValue('')

  await fillBuilder(page)
  await expect(builder(page).locator('[data-setup-builder-errors]')).toBeHidden()
  const value = await builder(page).locator('[data-setup-link]').inputValue()
  expect(value.indexOf('#')).toBeLessThan(value.indexOf('?setup='))
  expect(value).not.toContain('lead-dev-token')
  await expect(builder(page).locator('[data-setup-secret-warning]')).toBeHidden()
  await expect(builder(page)).toContainText('characters.')

  await builder(page).locator('[data-setup-carry]').check()
  await expect(builder(page).locator('[data-setup-secret-warning]')).toBeVisible()
  expect(await builder(page).locator('[data-setup-link]').inputValue()).not.toBe(value)

  expect(await storedEnvs(page)).toEqual(before)
})

test('the builder refuses a form the landing would refuse, and says which bound', async ({
  page,
}) => {
  await gotoFixture(page, APP_PAGE)
  await page.locator('[data-setup-builder-open]').click()
  await fillBuilder(page)
  await builder(page).locator('[data-setup-add-row="variable"]').click()
  const second = builder(page).locator('[data-setup-row="variable"]').nth(1)
  await second.locator('[data-setup-field="name"]').fill('auth.bearerAuth')

  const errors = builder(page).locator('[data-setup-builder-errors]')
  await expect(errors).toContainText('appears twice')
  await expect(builder(page).locator('[data-setup-link]')).toHaveValue('')
  await expect(builder(page).locator('[data-setup-preview]')).toBeDisabled()

  await second.locator('[data-setup-field="name"]').fill('tenant')
  await expect(errors).toBeHidden()
  await expect(builder(page).locator('[data-setup-link]')).not.toHaveValue('')
})

test('previewing as recipient opens the landing dialog, on a URL already scrubbed', async ({
  page,
}) => {
  await gotoFixture(page, APP_PAGE)
  await page.locator('[data-setup-builder-open]').click()
  await fillBuilder(page, { carrySecret: true })
  await builder(page).locator('[data-setup-preview]').click()

  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page)).toContainText('Creates the environment “Team staging”')
  await expect(row(page, 'auth.bearerAuth')).toContainText('••••')
  expect(page.url()).not.toContain('setup=')
  expect(await page.content()).not.toContain('lead-dev-token')

  await dialog(page).locator('[data-setup-apply]').click()
  await expect(activeEnvName(page)).toHaveText('Team staging')
  const created = (await storedEnvs(page)).find((env) => env.name === 'Team staging')
  expect(created.baseUrl).toBe('https://api.e2e.test/staging')
  expect(created.defaultHeaders).toEqual([{ name: 'X-Tenant', value: 'acme' }])
  expect(created.variables).toEqual([
    { name: 'auth.bearerAuth', value: 'lead-dev-token', sensitive: true },
  ])
})

test('cancelling a previewed build leaves storage byte-identical', async ({ page }) => {
  await gotoFixture(page, APP_PAGE)
  const before = await page.evaluate(() => window.localStorage.getItem('apidoc:environments'))
  await page.locator('[data-setup-builder-open]').click()
  await fillBuilder(page)
  await builder(page).locator('[data-setup-preview]').click()
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog(page)).not.toBeVisible()

  expect(await page.evaluate(() => window.localStorage.getItem('apidoc:environments'))).toBe(before)
  expect(page.url()).not.toContain('setup=')
})

test('the manager opens the same builder, beside no particular environment', async ({ page }) => {
  await gotoFixture(page, APP_PAGE)
  await openEnvManager(page)
  await page.locator('env-manager [data-env-build]').click()
  await expect(builder(page)).toBeVisible()
  await fillBuilder(page)
  const value = await builder(page).locator('[data-setup-link]').inputValue()
  expect(value).toContain('?setup=')
  expect((await storedEnvs(page)).some((env) => env.name === 'Team staging')).toBe(false)
})

test('applying a link introduces no storage key the inventory does not know', async ({ page }) => {
  const apidocKeys = () =>
    page.evaluate(() =>
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith('apidoc'))
        .sort(),
    )
  await gotoFixture(page, APP_PAGE)
  const before = await apidocKeys()
  // Without this, only the hash would change and the app would not boot again.
  await page.goto('about:blank')
  await gotoFixture(page, setupUrl(APP_PAGE, link(STAGING)))
  await dialog(page).locator('[data-setup-apply]').click()
  await expect(activeEnvName(page)).toHaveText('Staging')
  const added = (await apidocKeys()).filter((key) => !before.includes(key))
  expect(added).toEqual(['apidoc:environment.selected'])
})

test('a variable created by a link is redacted in the history like any other secret', async ({
  page,
}) => {
  const calls = await mockApi(page)
  const shared = {
    name: 'e2e',
    baseUrl: '',
    variables: [{ name: 'tenantKey', value: 'link-born-secret', sensitive: true }],
    defaultHeaders: [],
  }
  await gotoFixture(page, setupUrl(APP_PAGE, link(shared, { secrets: true })))
  await dialog(page).locator('[data-setup-apply]').click()

  await clickNavOp(page, 'listPets')
  await tryIt(page).getByRole('button', { name: 'Add header' }).click()
  await tryIt(page).locator('input[aria-label="Header name"]').last().fill('X-Tenant-Key')
  await tryIt(page).locator('input[aria-label="Header name"]').last().press('Tab')
  await tryIt(page)
    .locator('input[aria-label="Header name"]')
    .last()
    .locator('xpath=following-sibling::input[1]')
    .fill('{{tenantKey}}')
  await send(page)
  await expect.poll(() => calls.length).toBe(1)
  expect(calls[0].headers['x-tenant-key']).toBe('link-born-secret')

  await openHistory(page)
  const entry = page.locator('request-history-list .collapse').first()
  await entry.locator('input[type="checkbox"]').first().check()
  await expect(entry).toContainText('••••')
  await expect(entry).not.toContainText('link-born-secret')
})

test('the preview does not wait for a paint the document may never get', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0
  })
  await gotoFixture(page, setupUrl(APP_PAGE, link(STAGING)))
  await expect(dialog(page)).toBeVisible()
  await dialog(page).locator('[data-setup-apply]').click()
  await expect(activeEnvName(page)).toHaveText('Staging')
})

test('a link pasted into an already-open tab is scrubbed and previewed too', async ({ page }) => {
  await gotoFixture(page, APP_PAGE)
  await page.goto(setupUrl(APP_PAGE, link(STAGING), '#/op/listPets'))
  await expect(dialog(page)).toBeVisible()
  expect(page.url()).not.toContain('setup=')
  expect(page.url()).toContain('#/op/listPets')
  await dialog(page).locator('[data-setup-apply]').click()
  await expect(activeEnvName(page)).toHaveText('Staging')
})
