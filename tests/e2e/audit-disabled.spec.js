import { expect, test } from '@playwright/test'
import { expectFeatureUnreachable, gotoFixture, openSettings } from './helpers.js'

const PAGE = '/tests/e2e/fixtures/app-no-audit.html'

const open = (page, hash = '') => gotoFixture(page, PAGE + hash)

test('features.audit false leaves no entry point at all', async ({ page }) => {
  await expectFeatureUnreachable(page, {
    open,
    nav: ['Schema audit'],
    inPage: [
      { selector: 'settings-panel [data-audit-open]', reach: openSettings },
      { selector: 'settings-panel .modal-box:has-text("Schema audit")', reach: openSettings },
    ],
    routes: [{ hash: '#/audit', text: 'audit is disabled' }],
    search: ['audit'],
    exports: [{ selector: '[data-audit-copy]', reach: (p) => open(p, '#/audit') }],
    elements: ['audit-report'],
  })
})

test('the rest of the settings panel is intact', async ({ page }) => {
  await open(page)
  await openSettings(page)
  await expect(page.locator('settings-panel .modal-box')).toContainText('Stored data')
  await expect(page.locator('settings-panel [data-reset-all]')).toBeVisible()
})
