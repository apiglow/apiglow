import { test, expect } from '@playwright/test'
import { APP_PAGE, mockApi, tryIt, envTrigger, envOptions } from './helpers.js'

const drawer = (page) => page.locator('aside.api-drawer')
const sheet = (page) => page.locator('aside.api-sheet')
const fab = (page) => page.locator('.fab')
const menuBtn = (page) => page.locator('header button[aria-label="Navigation"]')

test('the nav is a drawer: closed by default, opened by the burger, closed by navigating', async ({
  page,
}) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await expect(page.locator('main h1')).toHaveText('List all pets')
  await expect(drawer(page)).not.toBeVisible()

  await menuBtn(page).click()
  await expect(drawer(page)).toBeVisible()
  await expect(menuBtn(page)).toHaveAttribute('aria-expanded', 'true')

  await page.locator('api-nav a[data-op-id="getPet"]').click()
  await expect(page.locator('main h1')).toHaveText('Get a pet by id')
  await expect(drawer(page)).not.toBeVisible()
})

test('a navigation opens the new page at the top', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/createPet`)
  await expect(page.locator('main h1')).toHaveText('Create a pet')

  const row = () =>
    page.evaluate(() => {
      const box = document.querySelector('main').parentElement
      return { top: box.scrollTop, scrollable: box.scrollHeight - box.clientHeight }
    })
  const scrollTo = (top) =>
    page.evaluate((y) => {
      document.querySelector('main').parentElement.scrollTop = y
    }, top)

  await scrollTo(500)
  expect((await row()).top).toBeGreaterThan(400)

  await menuBtn(page).click()
  await page.locator('api-nav a[data-op-id="listPets"]').click()
  await expect(page.locator('main h1')).toHaveText('List all pets')
  const landed = await row()
  expect(landed.scrollable).toBeGreaterThan(400)
  expect(landed.top).toBe(0)
})

test('the FAB steps out of the way going down and comes back going up', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/createPet`)
  await expect(fab(page)).toBeVisible()

  const scrollTo = (top, { byHand = true } = {}) =>
    page.evaluate(
      ([y, hand]) => {
        const row = document.querySelector('main').parentElement
        if (hand) row.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }))
        row.scrollTop = y
        return { at: row.scrollTop, scrollable: row.scrollHeight - row.clientHeight }
      },
      [top, byHand],
    )

  expect((await scrollTo(0)).scrollable).toBeGreaterThan(400)

  await scrollTo(400)
  await expect(fab(page)).not.toBeVisible()
  await scrollTo(120)
  await expect(fab(page)).toBeVisible()
  await scrollTo(0)
  await expect(fab(page)).toBeVisible()
})

test('a scroll the page did on its own leaves the FAB alone', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets/responses`)
  await expect(page.locator('section#responses')).toBeInViewport()
  await expect(fab(page)).toBeVisible()
})

test('the keyboard hints stay off a touch device', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  // `toBeHidden` also passes on a missing element: the count proves the chip exists.
  const chip = page.locator('header .api-kbd-hint')
  await expect(chip).toHaveCount(1)
  await expect(chip).toBeHidden()

  await page.getByRole('button', { name: /Search the docs/ }).click()
  await expect(page.locator('search-palette .modal-box')).toBeVisible()
  const legend = page.locator('search-palette .api-kbd-hint')
  await expect(legend).toHaveCount(1)
  await expect(legend).toBeHidden()
})

test('the try-it FAB opens the bottom sheet, and only exists on an operation', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/`)
  await expect(page.locator('main h1')).toBeVisible()
  await expect(fab(page)).not.toBeVisible()

  await page.goto(`${APP_PAGE}#/op/listPets`)
  await expect(fab(page)).toBeVisible()
  await expect(sheet(page)).not.toBeVisible()

  await page.getByRole('button', { name: 'Try it' }).click()
  await expect(sheet(page)).toBeVisible()
  await expect(fab(page)).not.toBeVisible()

  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await expect(sheet(page)).not.toBeVisible()
  await expect(fab(page)).toBeVisible()
})

test('a request can be sent from the bottom sheet', async ({ page }) => {
  const calls = await mockApi(page)
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await page.getByRole('button', { name: 'Try it' }).click()
  await expect(sheet(page)).toBeVisible()

  await tryIt(page).getByRole('button', { name: 'Send', exact: true }).click()
  await expect(tryIt(page)).toContainText('200')
  expect(calls).toHaveLength(1)
})

test('escape closes the open panel', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await page.getByRole('button', { name: 'Try it' }).click()
  await expect(sheet(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).not.toBeVisible()

  await menuBtn(page).click()
  await expect(drawer(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer(page)).not.toBeVisible()
})

test('dragging the sheet handle down closes it', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await page.getByRole('button', { name: 'Try it' }).click()
  await expect(sheet(page)).toBeVisible()

  const handle = sheet(page).locator('.touch-none').first()
  const box = await handle.boundingBox()
  await handle.dispatchEvent('pointerdown', {
    pointerType: 'touch',
    clientX: box.x + box.width / 2,
    clientY: box.y + 8,
  })
  for (const dy of [40, 90, 140]) {
    await page.evaluate(
      ([x, y]) =>
        window.dispatchEvent(
          new PointerEvent('pointermove', { pointerType: 'touch', clientX: x, clientY: y }),
        ),
      [box.x + box.width / 2, box.y + 8 + dy],
    )
  }
  await page.evaluate(() =>
    window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch' })),
  )
  await expect(sheet(page)).not.toBeVisible()
})

test('a guided run opens the sheet by itself: the stepper lives above the form', async ({
  page,
}) => {
  await mockApi(page, { status: 201, body: { id: 42, name: 'Rex' } })
  await page.goto(`${APP_PAGE}#/scenario/onboarding`)
  await page.locator('api-scenario-view').getByRole('button', { name: 'Duplicate' }).click()
  await page.locator('api-scenario-view').getByRole('button', { name: 'Step by step' }).click()

  await expect(sheet(page)).toBeVisible()
  await expect(page.locator('scenario-stepper')).toContainText('Step 1/3')
  await expect(tryIt(page)).toBeVisible()

  await page.locator('scenario-stepper [data-step-action="quit"]').click()
  await expect(page.locator('scenario-stepper')).toBeHidden()
})

test('the env switcher opens on tap, without needing focus', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await expect(page.locator('main h1')).toBeVisible()
  await envTrigger(page).click()
  await expect(page.locator('env-switcher .dropdown-content')).toBeVisible()
  await expect(envOptions(page)).toHaveCount(1)
})

test('the "Copy page" menu opens on tap, without needing focus', async ({ page }) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await page.locator('main details.dropdown > summary', { hasText: 'Copy page' }).click()
  await expect(page.getByRole('button', { name: 'Copy as Markdown' })).toBeVisible()
  await page.locator('main h1').click()
  await expect(page.getByRole('button', { name: 'Copy as Markdown' })).not.toBeVisible()
})

test('the export format menu opens inside the sheet and closes on an outside tap', async ({
  page,
}) => {
  await page.goto(`${APP_PAGE}#/op/listPets`)
  await page.getByRole('button', { name: 'Try it' }).click()
  const menu = page.locator('[data-export-bar] [data-format-picker] .dropdown-content')
  await page.locator('[data-export-bar] [data-format-picker] > summary').click()
  await expect(menu).toBeVisible()
  await page.locator('[data-export-bar]').getByText('EXPORT').click()
  await expect(menu).not.toBeVisible()
})
