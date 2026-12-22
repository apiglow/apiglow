import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { gotoApp, gotoFixture, openSettings } from './helpers.js'

const OVERLAY_PAGE = '/tests/e2e/fixtures/app-overlay.html'
const ARAZZO_PAGE = '/tests/e2e/fixtures/app-arazzo.html'

const nav = (page) => page.locator('api-nav')
const view = (page) => page.locator('api-scenario-view')
const openExportMenu = (page) => view(page).locator('[data-scenario-export-menu] > summary').click()

test('overlays are applied before the schema is read', async ({ page }) => {
  await gotoFixture(page, OVERLAY_PAGE)

  const link = nav(page).locator('a[data-op-id="listThings"]')
  await expect(link).toHaveText(/List widgets/)
  await expect(nav(page)).not.toContainText('List things')
  await expect(nav(page).locator('a[data-op-id="deleteThing"]')).toHaveCount(0)
  await expect(page.locator('main')).toContainText('Described by an overlay.')

  await page.goto(`${OVERLAY_PAGE}#/op/listThings`)
  await expect(page.locator('main h1')).toHaveText('List widgets')
})

test('the settings panel accounts for the overlays, applied and failed alike', async ({ page }) => {
  await gotoFixture(page, OVERLAY_PAGE)
  await openSettings(page)
  const panel = page.locator('settings-panel .modal-box')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Overlays')
  await expect(panel).toContainText('3 action(s) from 2 overlay(s)')
  await expect(panel).toContainText("$.paths['/orders'].get matches nothing")
})

test('the hand-offs say the file they give out is not the schema on screen', async ({ page }) => {
  await gotoFixture(page, OVERLAY_PAGE)

  await expect(page.locator('main')).toContainText(
    'What you read here is this file plus 2 OpenAPI overlay(s) this documentation applies on top',
  )

  const card = page.locator('details', { hasText: 'Use this API from an AI agent' })
  await card.locator('summary').click()
  await expect(card.getByText('cannot be pointed at')).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download llms.txt' }).click()
  const content = await readFile(await (await downloadPromise).path(), 'utf8')
  expect(content).toContain(
    'the machine-readable contract as published — this documentation renders it through 2 overlay(s) the file does not carry',
  )

  await page.goto(`${OVERLAY_PAGE}#/audit`)
  await expect(page.locator('audit-report')).toContainText(
    'This audit grades the schema with 2 OpenAPI overlay(s) this documentation applies',
  )
})

test('a declared third-party Arazzo document becomes the scenarios it holds', async ({ page }) => {
  await gotoFixture(page, ARAZZO_PAGE)

  const links = nav(page).locator('a[data-scenario-id]')
  await expect(links).toHaveCount(3)
  await expect(nav(page).locator('a[data-scenario-id="create-then-read"]')).toHaveText(
    'Pet operations — Create a pet, then read it back',
  )
  await expect(nav(page).locator('a[data-scenario-id="list-pets"]')).toBeAttached()
  await expect(nav(page).locator('a[data-scenario-id="read-account"]')).toHaveText(
    'Carried in the config',
  )
  await expect(page.locator('main [data-pinned-card="read-account"]')).toContainText('1 step(s)')

  await page.goto(`${ARAZZO_PAGE}#/scenario/create-then-read`)
  await expect(
    view(page).getByRole('heading', { name: /Create a pet, then read it back/ }),
  ).toBeVisible()
  await expect(view(page)).toContainText('provided')
  await expect(view(page).getByRole('button', { name: 'Duplicate' })).toBeVisible()
  await expect(view(page).locator('[data-step-request]')).toHaveText([
    'POST /pets',
    'GET /pets/{{petId}}',
  ])
  await expect(view(page)).toContainText('{{petId}} ← id')

  await expect(view(page).getByText('partial support')).toBeVisible()
  const degraded = view(page).locator('[data-scenario-degraded]')
  await expect(degraded).toContainText('AsyncAPI message (receive on /pets/events)')
  await expect(degraded).toContainText('names the source "petstore"')
})

test('the map links the Arazzo file the host already serves', async ({ page }) => {
  await gotoFixture(page, ARAZZO_PAGE)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download llms.txt' }).click()
  const content = await readFile(await (await downloadPromise).path(), 'utf8')

  expect(content).toContain('## Workflows')
  expect(content).toContain(
    '[Arazzo recipe](/tests/e2e/fixtures/e2e-third-party.arazzo.yaml) runs it unchanged in CI',
  )
  expect(content).toMatch(/- \[Carried in the config]\([^)]+#\/scenario\/read-account\): 1 step, /)
})

test('the CI job runs the very file the config declares', async ({ page }) => {
  await gotoFixture(page, ARAZZO_PAGE)
  await page.goto(`${ARAZZO_PAGE}#/scenario/create-then-read`)
  const panel = view(page).locator('[data-ci-panel]')
  await panel.locator('summary').click()

  await expect(panel).toContainText('your site already serves')
  const job = await panel.locator('pre').innerText()
  expect(job).toContain('curl -fsSL')
  expect(job).toContain('/tests/e2e/fixtures/e2e-third-party.arazzo.yaml')
  expect(job).not.toContain('actions/checkout')
  expect(job).toContain('--workflow create-then-read')
  await expect(panel).toContainText("This document is its author's own")

  await page.goto(`${ARAZZO_PAGE}#/scenario/read-account`)
  await expect(panel.locator('[data-ci-download]')).toBeVisible()
  await expect(panel).toContainText('arazzo/read-the-account.arazzo.json')
  const downloadPromise = page.waitForEvent('download')
  await panel.locator('[data-ci-download]').click()
  const recipe = JSON.parse(await readFile(await (await downloadPromise).path(), 'utf8'))
  expect(recipe.workflows[0].workflowId).toBe('read-account')
  expect(recipe.sourceDescriptions[0].url).toBe('https://api.production.test/openapi.json')
})

test('an Arazzo document exported by the app comes back in as a scenario', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await openExportMenu(page)
  const downloadPromise = page.waitForEvent('download')
  await view(page).getByText('Export as Arazzo 1.1').click()
  const path = await (await downloadPromise).path()
  const document = JSON.parse(await readFile(path, 'utf8'))
  expect(document.arazzo).toBe('1.1.0')

  await openExportMenu(page)
  await view(page).locator('[data-scenario-import]').click()
  await page.locator('input[type="file"]').setInputFiles(path)

  await expect(page.locator('.toast')).toContainText('1 Arazzo workflow(s) imported')
  await expect(page.locator('.toast')).toContainText('could not be converted')
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(2)
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)
  await expect(view(page).getByLabel('Scenario name')).toHaveValue('Onboarding')
})
