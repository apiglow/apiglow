import { test, expect } from '@playwright/test'
import { gotoApp, openAppMenu, openThemeList } from './helpers.js'

test('theme switcher applies the theme and survives a reload', async ({ page }) => {
  await gotoApp(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow')
  await openThemeList(page)
  await expect(page.locator('theme-switcher li button')).toHaveCount(5)
  await expect(page.locator('theme-switcher [data-mode="system"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.locator('theme-switcher li button', { hasText: /^dark$/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await openThemeList(page)
  await expect(page.locator('theme-switcher li button[aria-current="true"]')).toHaveText('dark')
})

test('system theme follows the OS scheme and an explicit pick detaches it', async ({ page }) => {
  await gotoApp(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow-dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow')
  await openThemeList(page)
  await page.locator('theme-switcher li button', { hasText: /^corporate$/ }).click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'corporate')
  await openThemeList(page)
  await page.locator('theme-switcher [data-mode="system"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow-dark')
})

test('the mode toggle flips within the current pair', async ({ page }) => {
  await gotoApp(page)
  await openThemeList(page)
  await page.locator('theme-switcher [data-mode="dark"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow-dark')
  await expect(page.locator('theme-switcher [data-mode="dark"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.locator('theme-switcher [data-mode="light"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow')

  await page.locator('theme-switcher li button', { hasText: /^light$/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await openThemeList(page)
  await page.locator('theme-switcher [data-mode="dark"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await page.locator('theme-switcher li button', { hasText: /^corporate$/ }).click()
  await openThemeList(page)
  await expect(page.locator('theme-switcher [aria-pressed="true"]')).toHaveCount(0)
  await page.locator('theme-switcher [data-mode="dark"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'apiglow-dark')
})

test('a standard built-in theme repaints for real, not just the attribute', async ({ page }) => {
  await gotoApp(page)
  const rootColor = (prop) =>
    page.evaluate(
      (p) => getComputedStyle(document.documentElement).getPropertyValue(p).trim(),
      prop,
    )
  const swatchPrimary = (theme) =>
    page
      .locator(`theme-switcher [data-theme="${theme}"] .bg-primary`)
      .first()
      .evaluate((n) => getComputedStyle(n).backgroundColor)

  const initialPrimary = await rootColor('--color-primary')
  const initialContent = await rootColor('--color-base-content')
  expect(initialPrimary).not.toBe('')

  await openThemeList(page)
  expect(await swatchPrimary('corporate')).not.toBe(await swatchPrimary('light'))
  expect(await swatchPrimary('apiglow')).not.toBe(await swatchPrimary('apiglow-dark'))

  await page.locator('theme-switcher li button', { hasText: /^corporate$/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'corporate')
  await expect.poll(() => rootColor('--color-primary')).not.toBe(initialPrimary)
  await expect.poll(() => rootColor('--color-base-content')).not.toBe(initialContent)

  await openThemeList(page)
  await page.locator('theme-switcher li button', { hasText: /^ApiGlow$/ }).click()
  await expect.poll(() => rootColor('--color-primary')).toBe(initialPrimary)
})

test('switching language downloads only that language file and translates the UI', async ({
  page,
}) => {
  const i18nRequests = []
  page.on('request', (r) => {
    if (r.url().includes('/i18n/') && r.url().endsWith('.json')) i18nRequests.push(r.url())
  })
  await gotoApp(page)
  expect(i18nRequests).toHaveLength(0)
  await openAppMenu(page)
  await page.locator('lang-switcher [data-lang-choice="fr"]').click()
  await page.waitForLoadState()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.getByRole('button', { name: 'Historique' })).toBeVisible()
  expect(i18nRequests.some((u) => u.endsWith('/fr.json'))).toBe(true)
  expect(i18nRequests.some((u) => u.endsWith('/en.json'))).toBe(false)
})

test.describe('a browser asking for French', () => {
  test.use({ locale: 'fr-CA' })

  test('is served French by default, and the menu still has the last word', async ({ page }) => {
    await gotoApp(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await expect(page.getByRole('button', { name: 'Historique' })).toBeVisible()

    await openAppMenu(page)
    await expect(page.locator('lang-switcher [data-lang-choice="browser"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await page.locator('lang-switcher [data-lang-choice="en"]').click()
    await page.waitForLoadState()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')

    await openAppMenu(page)
    await page.locator('lang-switcher [data-lang-choice="browser"]').click()
    await page.waitForLoadState()
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  })
})
