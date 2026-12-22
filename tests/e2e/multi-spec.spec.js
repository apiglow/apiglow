// Multi-spec (docs/multi-spec.md, criteria §7): spec selector,
// deep-links prefixed #/s/{id}/…, storage isolation per spec, and single
// form unchanged (bare routes, unprefixed keys).
import { test, expect } from '@playwright/test'
import {
  clickNavOp,
  envOptions,
  expectResponded,
  gotoApp,
  mockApi,
  openDrawerIfMobile,
  openEnvSwitcher,
  openHistory,
  send,
} from './helpers.js'

const MULTI_PAGE = '/tests/e2e/fixtures/app-multi.html'

async function gotoMulti(page, hash = '') {
  await page.goto(MULTI_PAGE + hash)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

function specTrigger(page) {
  return page.locator('spec-switcher summary')
}

async function switchSpec(page, specId) {
  await specTrigger(page).click()
  await page.locator(`spec-switcher [data-spec-option="${specId}"]`).click()
  // The switch reloads the page: we wait for the new spec's nav.
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
}

// The header's link to an API's home. Below sm it is the only one; above, it
// stands next to the brand — unless the brand already says the same name.
function specHome(page, title) {
  return page.getByRole('link', { name: `${title} — home page of this API` })
}

// Same host page, its config edited textually: `[from, to]` pairs.
async function gotoEdited(page, hash, edits) {
  await page.route(`**${MULTI_PAGE}`, async (route) => {
    const response = await route.fetch()
    let body = await response.text()
    for (const [from, to] of edits) body = body.replace(from, to)
    await route.fulfill({ response, body })
  })
  await gotoMulti(page, hash)
}

const gotoRenamed = (page, { title, productName }) =>
  gotoEdited(page, '#/s/pets/op/listPets', [
    ['"title": "Pets API"', `"title": ${JSON.stringify(title)}`],
    ['"E2E Multi Docs"', JSON.stringify(productName)],
  ])

function localStorageKeys(page) {
  return page.evaluate(() => Object.keys(window.localStorage))
}

test('the selector switches nav, doc, environments and routes (criterion 1)', async ({ page }) => {
  await gotoMulti(page)
  // The trigger does not write the spec's title — the link after it does. The
  // selector only keeps the tooltip, and the brand carries the version.
  await expect(specTrigger(page)).toHaveAttribute('title', /Pets API/)
  await expect(page.locator('header .navbar-start')).toContainText('1.0.0')
  await expect(page.locator('api-nav a[data-op-id="listPets"]')).toBeAttached()

  await switchSpec(page, 'billing')
  expect(page.url()).toContain('#/s/billing/')
  await expect(specTrigger(page)).toHaveAttribute('title', /Billing API/)
  await expect(page.locator('header .navbar-start')).toContainText('2.0.0')
  await expect(page.locator('api-nav a[data-op-id="listInvoices"]')).toBeAttached()
  await expect(page.locator('api-nav a[data-op-id="listPets"]')).toHaveCount(0)
  await expect(page.locator('main h1')).toHaveText('Billing E2E API')
  // Spec environments: root (shared) + the one declared by billing.
  await openEnvSwitcher(page)
  await expect(envOptions(page)).toHaveCount(2)
  await expect(envOptions(page).filter({ hasText: 'billing-env' })).toHaveCount(1)

  // The choice persists: returning without a hash reopens the selected spec.
  await page.goto(MULTI_PAGE)
  await expect(page.locator('api-nav a[data-op-id="listInvoices"]').first()).toBeAttached()
})

test('the header branding follows the active spec, with fallback to the root', async ({ page }) => {
  const brand = page.locator('header .navbar-start a').first()
  await gotoMulti(page)
  // pets declares nothing: root name, no logo. The version badge
  // lives in the brand in multi-spec too, hence the contains.
  await expect(brand).toContainText('E2E Multi Docs')
  await expect(brand.locator('img')).toHaveCount(0)

  await switchSpec(page, 'billing')
  await expect(brand).toContainText('Billing Docs')
  await expect(brand.locator('img')).toHaveAttribute('src', '/tests/e2e/fixtures/billing.svg')
})

test('the header names the active API, one click from its home', async ({ page }) => {
  await gotoMulti(page, '#/s/pets/op/listPets')
  const pets = specHome(page, 'Pets API')
  await expect(pets).toBeVisible()
  await expect(pets).toHaveText('Pets API')
  await expect(pets).not.toHaveAttribute('aria-current')

  await pets.click()
  await expect(page.locator('main h1')).toHaveText('E2E Test API')
  expect(page.url()).toMatch(/#\/s\/pets\/$/)
  await expect(pets).toHaveAttribute('aria-current', 'page')

  await switchSpec(page, 'billing')
  await expect(specHome(page, 'Billing API')).toBeVisible()
  await expect(pets).toHaveCount(0)
})

test('a docs page that is the home stays marked as such under its anchors', async ({ page }) => {
  await gotoEdited(page, '#/s/pets/', [
    ['"slug": "pagination"', '"slug": "pagination", "home": true'],
  ])
  await expect(specHome(page, 'Pets API')).toHaveAttribute('aria-current', 'page')
  await page.locator('h2#cursors a.md-anchor').click()
  await expect(page).toHaveURL(/#\/s\/pets\/page\/pagination\/cursors$/)
  await expect(specHome(page, 'Pets API')).toHaveAttribute('aria-current', 'page')
})

test('a brand that already says the title is not repeated, at any width', async ({ page }) => {
  await gotoRenamed(page, { title: 'Pets API', productName: 'Pets API' })
  for (const width of [360, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const named = page.locator('header a:visible', { hasText: 'Pets API' })
    await expect(named, `at ${width} px`).toHaveCount(1)
    await expect(named.getByText('Pets API'), `at ${width} px`).toBeVisible()
    // Below sm the title link; above, the brand, whose version is on screen.
    await expect(named, `at ${width} px`).toHaveAccessibleName(
      width < 640 ? 'Pets API — home page of this API' : 'Pets API 1.0.0 — home page of this API',
    )
  }
})

test('a long title truncates inside the one-line bar, after the brand has yielded', async ({
  page,
}) => {
  const title = 'Historical wagers and settlements – partner reporting API'
  await gotoRenamed(page, { title, productName: 'Contoso Developer Documentation' })
  const link = specHome(page, title)
  await expect(link).toHaveAttribute('title', new RegExp(title))
  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(link, `at ${width} px`).toBeVisible()
    const bar = await link.evaluate((node, oneLine) => {
      const header = node.closest('header')
      const name = node.firstElementChild
      const right = (el) => el.getBoundingClientRect().right
      const clipped = (el) => el.scrollWidth > el.clientWidth
      return {
        // One line from sm up. Below, two clamped ones, where a title that fits
        // already measures a rounding pixel more than its box.
        truncated: oneLine ? clipped(name) : name.scrollHeight > name.clientHeight + 1,
        brandYielded: !oneLine || clipped(header.querySelector('.navbar-start > a > span')),
        spill: right(node) - header.lastElementChild.getBoundingClientRect().left,
        height: header.offsetHeight,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    }, width >= 640)
    expect(bar.truncated, `whole at ${width} px`).toBe(true)
    expect(bar.brandYielded, `brand whole at ${width} px`).toBe(true)
    expect(bar.spill, `over the tools at ${width} px`).toBeLessThanOrEqual(0)
    expect(bar.overflow, `sideways scroll at ${width} px`).toBeLessThanOrEqual(0)
    // 320 px is below the floor of the single line (header.spec.js).
    if (width >= 360) expect(bar.height, `wrapped at ${width} px`).toBeLessThanOrEqual(56)
  }
})

test('a deep-link to a non-selected spec loads it directly (criterion 2)', async ({ page }) => {
  // Preference set on pets, then reload on a billing route: the
  // hash (rule 2) wins over the preference (rule 3).
  await gotoMulti(page)
  await gotoMulti(page, '#/s/billing/op/listInvoices')
  await expect(page.locator('api-endpoint-doc')).toContainText('List invoices')
  expect(page.url()).toContain('#/s/billing/op/listInvoices')
})

test('an unknown specId silently falls back to the home (§4.4)', async ({ page }) => {
  await gotoMulti(page, '#/s/nope/op/listPets')
  await expect(page.locator('main h1')).toHaveText('E2E Test API')
  await expect(() => expect(page.url()).toContain('#/s/pets/')).toPass()
})

test('environments and history are isolated per spec (criterion 4)', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoMulti(page, '#/s/pets/op/listPets')
  await send(page)
  await expectResponded(page)
  await expect.poll(() => calls.length).toBe(1)

  // Storage prefixed by spec: pets values cannot leak
  // to billing, they live under distinct keys.
  const keys = await localStorageKeys(page)
  expect(keys).toContain('apidoc:pets:environments')
  expect(keys).not.toContain('apidoc:environments')

  await openHistory(page)
  await expect(page.locator('request-history-list .modal-box .collapse')).toHaveCount(1)
  await page.keyboard.press('Escape')

  await switchSpec(page, 'billing')
  const billingKeys = await localStorageKeys(page)
  expect(billingKeys).toContain('apidoc:billing:environments')
  // billing's history does not show the entry sent from pets.
  await openHistory(page)
  await expect(page.locator('request-history-list .modal-box')).toBeVisible()
  await expect(page.locator('request-history-list .modal-box .collapse')).toHaveCount(0)
  // The list is scoped, the retention bound is not: it counts the entry sent
  // from pets, because that is the entry the purge will act on.
  await expect(page.locator('request-history-list .modal-box')).toContainText('1/500 entries kept')
})

test('scenarios are declared, routed and stored per spec (docs/scenarios.md §9)', async ({
  page,
}) => {
  await gotoMulti(page)
  const scenarios = page.locator('api-nav a[data-scenario-id]')
  // Declared in pets' specs[] entry: visible here, prefixed route.
  await openDrawerIfMobile(page)
  await scenarios.filter({ hasText: 'Onboarding' }).click()
  expect(page.url()).toContain('#/s/pets/scenario/onboarding')
  await expect(page.locator('api-scenario-view')).toContainText('3 step(s)')

  // A local scenario created under pets belongs only to pets.
  await openDrawerIfMobile(page)
  await page.locator('api-nav').getByRole('button', { name: '+ New scenario' }).click()
  await expect(scenarios).toHaveCount(2)
  expect(page.url()).toContain('#/s/pets/scenario/')

  await switchSpec(page, 'billing')
  // Neither pets' config scenario (no root merge), nor its local one.
  await expect(scenarios).toHaveCount(0)
})

// Per-spec overrides: almost all config is redeclared in an
// openapi.specs[] entry. billing cuts scenarios, imposes its theme and locks
// its environments — pets, meanwhile, keeps the root values.
test('each spec carries its own settings: theme, features, environment lock', async ({ page }) => {
  await gotoMulti(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await openDrawerIfMobile(page)
  await expect(
    page.locator('api-nav').getByRole('button', { name: '+ New scenario' }),
  ).toBeVisible()
  // Two root themes available: the selector is there.
  await expect(page.locator('theme-switcher')).toHaveCount(1)
  await openEnvSwitcher(page)
  await expect(
    page.locator('env-switcher').getByText('Environments', { exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')

  await switchSpec(page, 'billing')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  // Only one theme offered: nothing left to choose, the selector disappears.
  await expect(page.locator('theme-switcher')).toHaveCount(0)
  // Scenarios feature cut for this spec only.
  await openDrawerIfMobile(page)
  await expect(page.locator('api-nav').getByText('SCENARIOS')).toHaveCount(0)
  await openDrawerIfMobile(page)
  await expect(page.locator('api-nav').getByRole('button', { name: '+ New scenario' })).toHaveCount(
    0,
  )
  // Locked environments: the selector remains, management disappears.
  await openEnvSwitcher(page)
  await expect(envOptions(page)).toHaveCount(2)
  await expect(page.locator('env-switcher').getByText('Environments', { exact: true })).toHaveCount(
    0,
  )
})

test('single spec: bare routes, unprefixed keys, no selector (criterion 3)', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  await clickNavOp(page, 'getPet')
  // No spec prefix in generated URLs, no spec selector.
  expect(page.url()).toContain('#/op/getPet')
  expect(page.url()).not.toContain('#/s/')
  await expect(page.locator('spec-switcher summary')).toHaveCount(0)
  await expect(page.locator('header .navbar-start a')).toHaveCount(1)
  const keys = await localStorageKeys(page)
  expect(keys).toContain('apidoc:environments')
  expect(keys.filter((k) => k.includes(':pets:'))).toEqual([])
})

// The selector sits mid-header, between the brand and the tools, so its list
// starts around 250 px in — and daisyUI aligns it to that start. An 18 rem list
// therefore ran off the right edge and gave the whole page a horizontal scroll,
// which nothing else here would notice: the reflow suite measures the
// single-spec fixture, where there is no selector at all.
//
// A phone width and not 320 px: narrower, the header's first row runs out of
// room, the trigger wraps back to the left and the list fits by accident — the
// defect needs the brand, the version badge and the trigger to share a line.
test.describe('the spec list on a phone', () => {
  test.use({ viewport: { width: 412, height: 800 } })

  test('opens inside the viewport, and over the header rather than under it', async ({ page }) => {
    await gotoMulti(page)
    await specTrigger(page).click()
    const menu = page.locator('spec-switcher .dropdown-content')
    await expect(menu).toBeVisible()
    const geometry = await page.evaluate(() => {
      const box = document.querySelector('spec-switcher .dropdown-content').getBoundingClientRect()
      const option = document.querySelector('spec-switcher [data-spec-option]')
      const middle = { x: box.left + box.width / 2, y: option.getBoundingClientRect().top + 4 }
      return {
        left: box.left,
        right: box.right,
        width: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        // Below lg the header wraps: level with the environment pill, that pill
        // came later in the DOM and painted over the list's first entry.
        onTop: document.elementFromPoint(middle.x, middle.y)?.closest('spec-switcher') !== null,
      }
    })
    expect(geometry.left).toBeGreaterThanOrEqual(0)
    expect(geometry.right).toBeLessThanOrEqual(geometry.width)
    expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.width)
    expect(geometry.onTop).toBe(true)
  })
})
