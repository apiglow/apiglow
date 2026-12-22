import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
export const APP_NAME = pkg.name
export const APP_VERSION = pkg.version

export const APP_PAGE = '/tests/e2e/fixtures/app.html'
export const THEMES_PAGE = '/tests/e2e/fixtures/app-themes.html'
export const API_BASE = 'https://api.e2e.test'

export async function mockApi(page, respond = {}) {
  const calls = []
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': '*',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': '*',
  }
  await page.route(`${API_BASE}/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    calls.push({
      method: req.method(),
      url: req.url(),
      headers: await req.allHeaders(),
      body: req.postData(),
    })
    const chosen = typeof respond === 'function' ? (respond(req) ?? {}) : respond
    if (chosen.delayMs) await new Promise((r) => setTimeout(r, chosen.delayMs))
    await route.fulfill({
      status: chosen.status ?? 200,
      headers: { ...cors, ...(chosen.headers ?? {}) },
      contentType: 'application/json',
      body: JSON.stringify(chosen.body ?? [{ id: 1, name: 'Rex', status: 'available' }]),
    })
  })
  return calls
}

async function captureClipboard(page) {
  await page.addInitScript(() => {
    // Init scripts accumulate when a test navigates twice: without this guard, the second would
    // wrap the first.
    if (window.__copied !== undefined) return
    window.__copied = ''
    const write = navigator.clipboard?.writeText?.bind(navigator.clipboard)
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: async (payload) => {
        window.__copied = payload
        try {
          await write?.(payload)
        } catch {
          // WebKit and Firefox reject without a user gesture; the tests read the capture above.
        }
      },
    })
    const writeItems = navigator.clipboard?.write?.bind(navigator.clipboard)
    Object.defineProperty(navigator.clipboard, 'write', {
      configurable: true,
      value: async (items) => {
        window.__copied = await (await items[0].getType('text/plain')).text()
        try {
          await writeItems?.(items)
        } catch {
          // Same rejection as `writeText`.
        }
      },
    })
  })
}

export const canSeeFileBytes = (browserName) => browserName !== 'webkit'

export async function gotoApp(page, hash = '') {
  await gotoFixture(page, APP_PAGE + hash)
}

export async function gotoFixture(page, url) {
  await captureClipboard(page)
  await page.goto(url)
  // Attached, not visible: the links sit inside closed <details>.
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  if (/#\/(?:s\/[^/]+\/)?(?:op\/|first-call)/.test(url)) await openTryItIfMobile(page)
}

// Decided on the viewport, not on what is visible: right after a route render, visibility is a
// race.
const LG_BREAKPOINT_PX = 1024

export const isMobileLayout = (page) =>
  (page.viewportSize()?.width ?? LG_BREAKPOINT_PX) < LG_BREAKPOINT_PX

// `visibility` flips when the slide-in starts, and Playwright refuses to click a moving target:
// `transform: none` marks its end.
const expectSettled = (panel) => expect(panel).toHaveCSS('transform', 'none')

// Not `isVisible()`: a closing panel stays `visible` for its whole 0.25 s slide-out.
const isOpen = (panel) => panel.evaluate((node) => node.classList.contains('is-open'))

export async function openDrawerIfMobile(page) {
  if (!isMobileLayout(page)) return
  const drawer = page.locator('aside.api-drawer')
  if (await isOpen(drawer)) return
  await closeMobilePanels(page)
  await page.locator('header button[aria-label="Navigation"]').click()
  await expect(drawer).toBeVisible()
  await expectSettled(drawer)
}

export async function openTryItIfMobile(page) {
  if (!isMobileLayout(page)) return
  const sheet = page.locator('aside.api-sheet')
  if (await isOpen(sheet)) return
  // Many routes have no panel, so a button that never appears is not an error.
  const trigger = page.getByRole('button', { name: 'Try it' })
  const appeared = await trigger
    .waitFor({ state: 'visible', timeout: 2_000 })
    .then(() => true)
    .catch(() => false)
  if (!appeared) return
  await trigger.click()
  await expect(sheet).toBeVisible()
  await expectSettled(sheet)
}

export async function closeMobilePanels(page) {
  if (!isMobileLayout(page)) return
  const open = page.locator('aside.api-offcanvas.is-open')
  if (!(await open.count())) return
  await page.keyboard.press('Escape')
  await expect(open).toHaveCount(0)
  // `is-open` goes first; `visibility` flips only once the slide-out ends and the page can be
  // clicked again.
  await expect(page.locator('aside.api-drawer')).not.toBeVisible()
  await expect(page.locator('aside.api-sheet')).not.toBeVisible()
}

export async function editInDoc(page, edit) {
  await closeMobilePanels(page)
  await edit()
  await openTryItIfMobile(page)
}

export const clickInDoc = (page, locator) => editInDoc(page, () => locator.click())

// Located by `data-ops`: a closed group's links are not in the DOM yet.
export async function clickNavOp(page, opId) {
  await openDrawerIfMobile(page)
  const link = page.locator(`api-nav a[data-op-id="${opId}"]`)
  if (!(await link.isVisible())) {
    // Retried: the scenario store answers after boot and re-renders the nav, which can fold the
    // group again.
    await expect(async () => {
      await page.locator(`api-nav details[data-ops~="${opId}"]`).evaluate((group) => {
        for (let node = group; node; node = node.parentElement?.closest('details')) node.open = true
      })
      await expect(link).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 10_000 })
  }
  await link.click()
  await openTryItIfMobile(page)
}

export async function gotoOp(page, fixture, opId, title = null) {
  await gotoFixture(page, fixture)
  await clickNavOp(page, opId)
  const heading = page.locator('main h1')
  await (title ? expect(heading).toHaveText(title) : expect(heading).toBeVisible())
}

export async function openHistory(page) {
  await closeMobilePanels(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.locator('request-history-list .modal-box')).toBeVisible()
}

export async function openSearch(page) {
  await closeMobilePanels(page)
  await page.getByRole('button', { name: /Search the docs/ }).click()
  await expect(page.locator('search-palette input[type="search"]')).toBeVisible()
}

export async function openAppMenu(page) {
  await closeMobilePanels(page)
  const trigger = page.locator('[data-app-menu]')
  if (!(await trigger.evaluate((node) => node.parentElement.open))) await trigger.click()
}

export async function openThemeList(page) {
  await openAppMenu(page)
  const toggle = page.locator('[data-theme-palettes]')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
}

export async function openSettings(page) {
  await openAppMenu(page)
  await page.locator('[data-menu-settings]').click()
  await expect(page.locator('settings-panel .modal-box')).toBeVisible()
}

export function tryIt(page) {
  return page.locator('api-try-it-panel')
}

export function panelParam(page, name) {
  return tryIt(page)
    .locator('.api-param')
    .filter({ has: page.locator(`code:text-is("${name}")`) })
}

export function panelField(page, name) {
  return panelParam(page, name).locator('input, select')
}

export function credentialsCard(page) {
  return tryIt(page).locator('.collapse', { hasText: 'Credentials' })
}

export function envTrigger(page) {
  return page.locator('env-switcher summary')
}

export function activeEnvName(page) {
  return page.locator('env-switcher [data-env-name]')
}

export function envOptions(page) {
  return page.locator('env-switcher [data-env-option]')
}

export async function openEnvSwitcher(page) {
  await closeMobilePanels(page)
  await envTrigger(page).click()
  await expect(page.locator('env-switcher .dropdown-content')).toBeVisible()
}

export async function selectEnv(page, name) {
  await openEnvSwitcher(page)
  await envOptions(page).filter({ hasText: name }).first().click()
  await expect(activeEnvName(page)).toHaveText(name)
}

export async function openEnvManager(page) {
  await openEnvSwitcher(page)
  await page.locator('env-switcher').getByRole('button', { name: 'Environments' }).click()
  await expect(page.locator('env-manager [data-env-editor]')).toBeVisible()
}

export async function closeEnvManager(page) {
  await page.locator('env-manager [data-env-editor] button.btn-circle.absolute').click()
  await expect(page.locator('env-manager [data-env-editor]')).not.toBeVisible()
}

export function clipboardText(page) {
  return page.evaluate(() => window.__copied)
}

export async function send(page) {
  await openTryItIfMobile(page)
  await tryIt(page).getByRole('button', { name: 'Send', exact: true }).click()
}

// Scoped to the response panel: the send indicator also shows "N ms" while the request is in
// flight.
export async function expectResponded(page) {
  await expect(tryIt(page).locator('.api-response-view')).toContainText(/\d+ ms/)
}

const ENTRY_CLASSES = ['nav', 'inPage', 'routes', 'search', 'exports', 'elements']

/**
 * @param {object} checklist
 *   - `open(page, hash)`: opens the fixture with the flag off
 *   - `nav`: texts that must not appear in the nav
 *   - `inPage`: `{ selector, reach? }` entry points inside the page; `reach`
 *     opens whatever surface hosts them (settings, history…)
 *   - `routes`: `{ hash, text }` deep links that must land on the refusal page
 *   - `search`: queries the palette must answer without the feature
 *   - `exports`: `{ selector, reach? }` export controls that must not exist
 *   - `elements`: custom-element tags that must never be constructed
 */
export async function expectFeatureUnreachable(page, checklist) {
  const unanswered = ENTRY_CLASSES.filter((name) => !(name in checklist))
  if (unanswered.length) {
    throw new Error(`Entry classes left unanswered: ${unanswered.join(', ')}`)
  }
  const { open } = checklist
  const expectNoElements = async () => {
    for (const tag of checklist.elements) await expect(page.locator(tag)).toHaveCount(0)
  }

  await open(page)
  for (const label of checklist.nav) {
    await expect(page.locator('api-nav').getByText(label)).toHaveCount(0)
  }
  await expectNoElements()

  // Reopened each time: `reach` changes the page, and a leftover state could hide the next entry
  // point.
  for (const { selector, reach } of [...checklist.inPage, ...checklist.exports]) {
    await open(page)
    if (reach) await reach(page)
    await expect(page.locator(selector)).toHaveCount(0)
  }

  for (const { hash, text } of checklist.routes) {
    await open(page, hash)
    await expect(page.locator('main')).toContainText(text)
    await expectNoElements()
  }

  await open(page)
  for (const query of checklist.search) {
    await openSearch(page)
    const input = page.locator('search-palette input[type="search"]')
    await input.fill(query)
    await expect(page.locator('search-palette')).not.toContainText(query)
    await page.keyboard.press('Escape')
  }
}
