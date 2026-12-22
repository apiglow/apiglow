import { expect, test } from '@playwright/test'
import {
  APP_VERSION,
  clickNavOp,
  closeMobilePanels,
  expectResponded,
  gotoApp,
  mockApi,
  openDrawerIfMobile,
  openHistory,
  openSettings,
  openThemeList,
  send,
} from './helpers.js'

function panel(page) {
  return page.locator('settings-panel .modal-box')
}

function row(page, id) {
  return panel(page).locator(`li[data-dataset="${id}"]`)
}

function count(page, id) {
  return panel(page).locator(`[data-count-for="${id}"]`)
}

// The snapshot is written on idle and the panel reads its counts once, on opening: wait for the
// write first.
function snapshotCount(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        // No version number: the app owns the database and its upgrades.
        const request = indexedDB.open('apidoc-schema')
        request.onerror = () => resolve(-1)
        request.onsuccess = () => {
          const counted = request.result.transaction('snapshots').objectStore('snapshots').count()
          counted.onsuccess = () => resolve(counted.result)
          counted.onerror = () => resolve(-1)
        }
      }),
  )
}

// The second click confirms: the button is replaced in place by a confirm/cancel pair.
async function clearRow(page, id) {
  await row(page, id).getByRole('button', { name: 'Clear', exact: true }).click()
  await row(page, id).getByRole('button', { name: 'Clear', exact: true }).click()
}

test('the inventory reports what the browser holds', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)

  await openSettings(page)
  await expect(count(page, 'history')).toHaveText('1')
  await expect(count(page, 'environments')).toHaveText('1')
  await expect(count(page, 'scenarios')).toHaveText('0')
  await expect(count(page, 'preferences')).toHaveText('0')

  await page.locator('settings-panel .modal-box button.btn-circle').click()
  await openThemeList(page)
  await page.locator('theme-switcher li button', { hasText: /^dark$/ }).click()
  await openSettings(page)
  await expect(count(page, 'preferences')).toHaveText('1')
})

test('a config scenario is not stored data, its duplicate is', async ({ page }) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await openSettings(page)
  await expect(count(page, 'scenarios')).toHaveText('0')

  await page.locator('settings-panel .modal-box button.btn-circle').click()
  await openDrawerIfMobile(page)
  await page.locator('api-nav a[data-scenario-id="onboarding"]').click()
  await page.locator('api-scenario-view').getByRole('button', { name: 'Duplicate' }).click()
  await openDrawerIfMobile(page)
  await expect(page.locator('api-nav a[data-scenario-id]')).toHaveCount(2)

  await openSettings(page)
  await expect(count(page, 'scenarios')).toHaveText('1')
})

test('an empty dataset offers no purge', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await expect(count(page, 'history')).toHaveText('0')
  await expect(row(page, 'history').getByRole('button', { name: 'Clear' })).toBeDisabled()
})

test('clearing the history empties it for real, and only it', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)

  await openSettings(page)
  await clearRow(page, 'history')
  await expect(count(page, 'history')).toHaveText('0')
  await expect(page.locator('[data-live-region]')).toContainText('Request history')
  await expect(count(page, 'environments')).toHaveText('1')

  await page.locator('settings-panel .modal-box button.btn-circle').click()
  await openHistory(page)
  await expect(page.locator('request-history-list .modal-box')).not.toContainText('/pets')
})

test('a purge asks before running and can be called off', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)

  await openSettings(page)
  const clear = row(page, 'history').getByRole('button', { name: 'Clear', exact: true })
  await clear.click()
  await expect(row(page, 'history').getByRole('button', { name: 'Cancel' })).toBeVisible()
  await row(page, 'history').getByRole('button', { name: 'Cancel' }).click()
  await expect(count(page, 'history')).toHaveText('1')
  await expect(clear).toBeFocused()
})

test('erasing everything reloads on a first-visit state', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)
  await closeMobilePanels(page)
  await openThemeList(page)
  await page.locator('theme-switcher li button', { hasText: /^dark$/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await openSettings(page)
  await panel(page).getByRole('button', { name: 'Erase everything and reload' }).click()
  // Armed before the click: `waitForLoadState` alone can be answered by the document about to be
  // replaced.
  const reloaded = page.waitForEvent('framenavigated')
  await panel(page).getByRole('button', { name: 'Erase everything', exact: true }).click()
  await reloaded

  await page.waitForLoadState()
  await openDrawerIfMobile(page)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow')
  await expect.poll(() => snapshotCount(page)).toBe(1)
  await openSettings(page)
  await expect(count(page, 'history')).toHaveText('0')
  await expect(count(page, 'preferences')).toHaveText('0')
  await expect(count(page, 'snapshots')).toHaveText('1')
  await expect(page.getByRole('button', { name: /Schema changed/ })).toHaveCount(0)
})

test('diagnostics name the bundle and the schema behind the page', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  const diagnostics = panel(page).locator('dl')
  await expect(diagnostics).toContainText(APP_VERSION)
  await expect(diagnostics).toContainText('e2e-api.json')
  await expect(diagnostics).not.toContainText('Spec')
})
