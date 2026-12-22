import { expect, test } from '@playwright/test'
import { APP_PAGE, openAppMenu } from './helpers.js'

// One row: the header's `min-h-14`, in px.
const ONE_LINE = 56

const WIDTHS = [320, 360, 390, 414, 480, 640, 768, 834, 1024, 1280, 1440, 1920, 2560]

const header = (page) => page.locator('header').first()

const headerHeight = (page) =>
  header(page)
    .boundingBox()
    .then((box) => box.height)

const scrolls = (page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  )

test('the bar holds one line from 360 px up, and never scrolls sideways', async ({ page }) => {
  await page.goto(APP_PAGE)
  await expect(page.locator('main h1')).toBeVisible()
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await expect
      .poll(() => scrolls(page), { message: `sideways scroll at ${width} px` })
      .toBe(false)
    if (width < 360) continue
    expect(await headerHeight(page), `wrapped at ${width} px`).toBeLessThanOrEqual(ONE_LINE)
  }
})

test('exactly one search trigger is on the bar at every width', async ({ page }) => {
  await page.goto(APP_PAGE)
  const triggers = page.getByRole('button', { name: /Search the docs/ })
  for (const width of [320, 390, 640, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(triggers, `at ${width} px`).toHaveCount(1)
    await expect(triggers, `at ${width} px`).toBeVisible()
  }
  await page.setViewportSize({ width: 390, height: 800 })
  await triggers.click()
  await expect(page.locator('search-palette input[type="search"]')).toBeVisible()
})

test('the navigation column no longer carries a search trigger', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.goto(APP_PAGE)
  await expect(
    page.locator('api-nav').getByRole('button', { name: /Search the docs/ }),
  ).toHaveCount(0)
  await expect(page.locator('api-nav [data-collapse-groups]')).toBeVisible()
})

test('a status badge keeps its name when it drops its label', async ({ page }) => {
  await page.goto(APP_PAGE)
  const badge = page.locator('header button.btn-warning').first()
  await badge.evaluate((node) => node.classList.remove('hidden'))

  await page.setViewportSize({ width: 390, height: 800 })
  await expect(badge).toBeVisible()
  await expect(badge).toHaveAccessibleName(/Schema updated/i)
  await expect(badge.locator('[data-status-label]')).toBeHidden()

  await page.setViewportSize({ width: 1440, height: 800 })
  await expect(badge.locator('[data-status-label]')).toBeVisible()
  await expect(badge).toHaveAccessibleName(/Schema updated/i)
})

test('the preferences menu holds the theme, the language, the settings and About', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.goto(APP_PAGE)
  await openAppMenu(page)
  await expect(page.locator('theme-switcher [data-mode="system"]')).toBeVisible()
  await expect(page.locator('lang-switcher [data-lang-choice="fr"]')).toBeVisible()
  await expect(page.locator('[data-menu-settings]')).toBeVisible()
  await expect(page.locator('[data-menu-about]')).toBeVisible()
  await expect(page.locator('header > .navbar-end > theme-switcher')).toHaveCount(0)
  await expect(page.locator('header > .navbar-end > lang-switcher')).toHaveCount(0)
})
