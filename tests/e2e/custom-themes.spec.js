import { expect, test } from '@playwright/test'
import { gotoFixture, openThemeList, THEMES_PAGE } from './helpers.js'

const rootToken = (page, token) =>
  page.evaluate(
    (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    token,
  )

// Polled: an extending theme is filled on app.css's load event, which is not ordered against the
// first render.
const expectToken = (page, token, value) => expect.poll(() => rootToken(page, token)).toBe(value)

function themeOption(page, name) {
  return page.locator('theme-switcher li button', { hasText: new RegExp(`^${name}$`) })
}

async function selectTheme(page, name) {
  await openThemeList(page)
  await themeOption(page, name).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', name)
}

test('custom themes join the switcher, swatches included', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await openThemeList(page)
  await expect(page.locator('theme-switcher li button')).toHaveCount(5)
  await expect(themeOption(page, 'acme').locator('[data-theme="acme"] .bg-primary')).toHaveCSS(
    'background-color',
    'rgb(109, 40, 217)',
  )
  await expect(themeOption(page, 'neon').locator('[data-theme="neon"] .bg-primary')).toHaveCSS(
    'background-color',
    'rgb(34, 211, 238)',
  )
})

test('a standalone custom theme applies its tokens and its color scheme', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await selectTheme(page, 'neon')
  await expectToken(page, '--color-primary', '#22d3ee')
  await expectToken(page, '--radius-box', '1.5rem')
  await expectToken(page, '--border', '2px')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
})

test('an extending theme inherits its base and overrides only what it declares', async ({
  page,
}) => {
  await gotoFixture(page, THEMES_PAGE)
  const darkBase = await rootToken(page, '--color-base-100')
  const darkNeutral = await rootToken(page, '--color-neutral')
  expect(darkBase).not.toBe('')

  await selectTheme(page, 'acme')
  await expectToken(page, '--color-primary', '#6d28d9')
  await expectToken(page, '--radius-box', '0.25rem')
  await expectToken(page, '--color-base-100', darkBase)
  await expectToken(page, '--color-neutral', darkNeutral)
})

test('an in-place override beats the built-in rule and keeps the rest of it', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  const darkBase = await rootToken(page, '--color-base-100')
  await selectTheme(page, 'light')
  await expectToken(page, '--color-primary', '#b91c1c')
  const lightBase = await rootToken(page, '--color-base-100')
  expect(lightBase).not.toBe(darkBase)
  expect(lightBase).not.toBe('')
})

test('a host-CSS theme applies without the app knowing about it', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await selectTheme(page, 'hostbrand')
  await expectToken(page, '--color-base-100', '#101820')
  await expectToken(page, '--color-primary', '#14b8a6')
})

test('a host-CSS block overrides a built-in theme in place', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectToken(page, '--color-accent', '#ff2d92')
})

test('a custom theme survives a reload', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await selectTheme(page, 'neon')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'neon')
  await expectToken(page, '--color-primary', '#22d3ee')
})
