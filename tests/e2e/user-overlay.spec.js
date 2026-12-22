import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { closeMobilePanels, clickNavOp, gotoApp, gotoFixture, openSettings } from './helpers.js'

const OVERLAY_PAGE = '/tests/e2e/fixtures/app-overlay.html'
const MULTI_PAGE = '/tests/e2e/fixtures/app-multi.html'
const SEED_PAGE = '/tests/e2e/fixtures/app-seed-overlay.html'
const KEY = 'apidoc:user-overlay'
const SEED_KEY = 'apidoc:user-overlay-seed'

const panel = (page) => page.locator('settings-panel .modal-box')
const section = (page) => panel(page).locator('section:has([data-user-overlay])')
const editor = (page) => panel(page).locator('[data-user-overlay]')
const report = (page) => panel(page).locator('[data-user-overlay-report]')
const badge = (page) => page.locator('[data-user-overlay-badge]')

function overlayDoc(actions) {
  return { overlay: '1.1', info: { title: 'Local fixes', version: '1.0.0' }, actions }
}

const renamePets = (summary) =>
  overlayDoc([{ target: "$.paths['/pets'].get", update: { summary } }])

const stored = (page, key = KEY) => page.evaluate((k) => window.localStorage.getItem(k), key)

// Not an init script: it would seed the key again on the reload that must find it gone.
async function seedOverlay(page, document) {
  await gotoApp(page)
  await page.evaluate(
    ([k, raw]) => window.localStorage.setItem(k, raw),
    [KEY, JSON.stringify(document)],
  )
  await page.reload()
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

async function fillOverlay(page, document) {
  await editor(page).fill(JSON.stringify(document, null, 2))
}

async function waitForReload(page) {
  await page.waitForLoadState()
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

test('a saved patch is applied on the next load, and the page says so', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await expect(editor(page)).toHaveValue(/"overlay": "1\.1"/)
  await expect(editor(page)).toHaveValue(/x-example-action/)

  await fillOverlay(page, renamePets('List the pets we kept'))
  await panel(page).locator('[data-user-overlay-save]').click()
  await waitForReload(page)

  await expect(page.locator('main')).toContainText(
    'What you read here is this file plus 1 OpenAPI overlay(s), your own local patch included',
  )

  await clickNavOp(page, 'listPets')
  await expect(page.locator('main h1')).toHaveText('List the pets we kept')

  await closeMobilePanels(page)
  await expect(badge(page)).toBeVisible()
  await badge(page).click()
  await expect(editor(page)).toBeFocused()
  await expect(editor(page)).toHaveValue(/List the pets we kept/)
  await expect(panel(page)).toContainText('Local patch')
  await expect(panel(page)).toContainText('yours, applied last')
})

test('the user patch outranks the host overlays on the same node', async ({ page }) => {
  await gotoFixture(page, OVERLAY_PAGE)
  await expect(page.locator('api-nav a[data-op-id="listThings"]')).toHaveText(/List widgets/)

  await openSettings(page)
  await fillOverlay(
    page,
    overlayDoc([{ target: "$.paths['/things'].get", update: { summary: 'List gizmos' } }]),
  )
  await panel(page).locator('[data-user-overlay-save]').click()
  await waitForReload(page)

  await expect(page.locator('api-nav a[data-op-id="listThings"]')).toHaveText(/List gizmos/)
  await closeMobilePanels(page)
  await openSettings(page)
  await expect(panel(page)).toContainText('4 action(s) from 3 overlay(s)')
  await expect(panel(page)).toContainText('yours, applied last (overlay 3)')
})

test('Check reports what each action would touch, and writes nothing', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await fillOverlay(
    page,
    overlayDoc([
      { target: "$.paths['/nope'].get", update: { summary: 'Nowhere' } },
      { target: "$.paths['/pets'].get", update: { summary: 'Somewhere' } },
    ]),
  )
  await panel(page).locator('[data-user-overlay-check]').click()

  await expect(report(page)).toContainText('1 of 2 action(s) would apply. Nothing was saved.')
  await expect(report(page)).toContainText('1 node(s)')
  await expect(report(page)).toContainText("$.paths['/nope'].get matches nothing")

  expect(await stored(page)).toBeNull()
  await expect(panel(page)).toBeVisible()
  await expect(badge(page)).toHaveCount(0)
})

test('a document over the cap is refused, and nothing is stored', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await fillOverlay(
    page,
    overlayDoc([{ target: '$.info', update: { description: 'x'.repeat(70_000) } }]),
  )
  await panel(page).locator('[data-user-overlay-save]').click()

  await expect(report(page)).toContainText('over the 64 KB kept per schema')
  await expect(report(page)).toContainText('Nothing was saved.')
  expect(await stored(page)).toBeNull()
  await expect(panel(page)).toBeVisible()
})

test('invalid JSON is refused with the reason, and the download waits for it', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await editor(page).fill('overlay: 1.1\nactions: []\n')
  await expect(panel(page).locator('[data-user-overlay-download]')).toBeDisabled()
  await panel(page).locator('[data-user-overlay-save]').click()
  await expect(report(page)).toContainText('The editor takes JSON only')
  expect(await stored(page)).toBeNull()
})

test('the frame names the weight of the document, and why it cannot be filed', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await expect(section(page)).toContainText('No patch')
  await expect(section(page)).toContainText('/ 64 KB')

  await editor(page).fill('overlay: 1.1\n')
  await expect(section(page)).toContainText('Invalid JSON')
  await editor(page).fill('{ "title": "a schema, pasted in the wrong box" }')
  await expect(section(page)).toContainText('Not an overlay')
})

test('editing the document drops the dry run that judged it', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await fillOverlay(page, renamePets('List the pets we kept'))
  await panel(page).locator('[data-user-overlay-check]').click()
  await expect(report(page)).toContainText('1 of 1 action(s) would apply')

  await editor(page).fill('{')
  await expect(report(page)).not.toContainText('would apply')
  await expect(report(page)).toContainText('Check reports what each action would touch')
})

test('removing the patch brings the published schema back', async ({ page }) => {
  await seedOverlay(page, renamePets('List the pets we kept'))
  await closeMobilePanels(page)
  await badge(page).click()
  await section(page).getByRole('button', { name: 'Remove the patch' }).click()
  await section(page).getByRole('button', { name: 'Clear', exact: true }).click()
  await waitForReload(page)

  await closeMobilePanels(page)
  await expect(badge(page)).toHaveCount(0)
  expect(await stored(page)).toBeNull()
  await clickNavOp(page, 'listPets')
  await expect(page.locator('main h1')).toHaveText('List all pets')
})

test('the settings purge clears the stored patch', async ({ page }) => {
  await seedOverlay(page, renamePets('List the pets we kept'))
  await openSettings(page)
  await expect(panel(page).locator('[data-count-for="preferences"]')).toHaveText('1')
  const row = panel(page).locator('li[data-dataset="preferences"]')
  await row.getByRole('button', { name: 'Clear', exact: true }).click()
  await row.getByRole('button', { name: 'Clear', exact: true }).click()
  await waitForReload(page)

  expect(await stored(page)).toBeNull()
  await closeMobilePanels(page)
  await expect(badge(page)).toHaveCount(0)
})

test('the patch and its file are scoped to the active spec', async ({ page }) => {
  await gotoFixture(page, MULTI_PAGE)
  await openSettings(page)
  const document = renamePets('List the pets we kept')
  await fillOverlay(page, document)

  const downloadPromise = page.waitForEvent('download')
  await panel(page).locator('[data-user-overlay-download]').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('overlay-pets.json')
  expect(JSON.parse(readFileSync(await download.path(), 'utf8'))).toEqual(document)

  await panel(page).locator('[data-user-overlay-save]').click()
  await waitForReload(page)
  expect(await stored(page, 'apidoc:pets:user-overlay')).not.toBeNull()
  expect(await stored(page)).toBeNull()
  await clickNavOp(page, 'listPets')
  await expect(page.locator('main h1')).toHaveText('List the pets we kept')
})

test('the audit grades the patched document, the schema download stays the published file', async ({
  page,
}) => {
  await seedOverlay(page, overlayDoc([{ target: '$.info', update: { title: 'Patched API' } }]))
  await gotoApp(page, '#/audit')
  const identity = page.locator('audit-report [data-audit-identity]')
  await expect(identity.locator('h2')).toHaveText('Patched API')
  await expect(identity).toContainText(
    'This audit grades the schema with 1 OpenAPI overlay(s) applied, your own local patch included',
  )

  const downloadPromise = page.waitForEvent('download')
  await identity.getByRole('button', { name: 'Download the OpenAPI file' }).click()
  const download = await downloadPromise
  const served = readFileSync(new URL('./fixtures/e2e-api.json', import.meta.url), 'utf8')
  expect(readFileSync(await download.path(), 'utf8')).toBe(served)
})

test('a patch declared by the host applies on the first visit, and says who wrote it', async ({
  page,
}) => {
  await gotoFixture(page, SEED_PAGE)
  await clickNavOp(page, 'listThings')
  await expect(page.locator('main h1')).toHaveText('List things (patched by the docs)')
  await closeMobilePanels(page)
  await expect(badge(page)).toBeVisible()

  await openSettings(page)
  await expect(editor(page)).toHaveValue(/Seeded fixes/)
  await expect(section(page)).toContainText('This documentation provides this patch')
  await expect(section(page)).toContainText('Patch from this documentation')
  await expect(panel(page)).toContainText('from this documentation')
  await expect(panel(page)).not.toContainText('yours, applied last')
})

test('editing the seeded patch makes it the reader’s own', async ({ page }) => {
  await gotoFixture(page, SEED_PAGE)
  await openSettings(page)
  await fillOverlay(page, overlayDoc([{ target: '$.info', update: { title: 'Mine now' } }]))
  await panel(page).locator('[data-user-overlay-save]').click()
  await waitForReload(page)

  await openSettings(page)
  await expect(section(page)).toContainText('Patch active')
  await expect(section(page)).not.toContainText('This documentation provides this patch')
  await expect(panel(page)).toContainText('yours, applied last')
})

test('removing the host’s patch keeps it removed across reloads', async ({ page }) => {
  await gotoFixture(page, SEED_PAGE)
  await openSettings(page)
  await section(page).getByRole('button', { name: 'Remove the patch' }).click()
  await section(page).getByRole('button', { name: 'Clear', exact: true }).click()
  await waitForReload(page)

  await page.reload()
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  expect(await stored(page)).toBeNull()
  expect(await stored(page, SEED_KEY)).not.toBeNull()
  await closeMobilePanels(page)
  await expect(badge(page)).toHaveCount(0)
  await clickNavOp(page, 'listThings')
  await expect(page.locator('main h1')).toHaveText('List things')
})
