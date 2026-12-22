import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  clickNavOp,
  clipboardText,
  closeMobilePanels,
  envTrigger,
  expectResponded,
  gotoApp,
  mockApi,
  openDrawerIfMobile,
  openEnvManager,
  openHistory,
  openTryItIfMobile,
  panelField,
  send,
  tryIt,
} from './helpers.js'

const nav = (page) => page.locator('api-nav')
const openCapture = (page) =>
  tryIt(page).locator('[data-scenario-capture]').first().locator('summary').click()
const view = (page) => page.locator('api-scenario-view')
const step = (page, index) => view(page).locator('li[data-step-id]').nth(index)
const scenarioTitle = (page) => nav(page).locator('li.menu-title').filter({ hasText: 'Scenarios' })
const nameField = (page) => view(page).getByLabel('Scenario name')

test('the nav always offers the Scenarios section, config scenarios first', async ({ page }) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await expect(scenarioTitle(page)).toBeVisible()
  await expect(nav(page).locator('a[data-scenario-id="onboarding"]')).toHaveText('Onboarding')
  await expect(nav(page).getByRole('button', { name: '+ New scenario' })).toBeVisible()
  await expect(nav(page).locator('[data-scenario-start]')).toHaveCount(0)
})

test('with no scenario at all, the nav shows a single entry that creates one', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/app-inline.html')
  await openDrawerIfMobile(page)
  await expect(nav(page).locator('a[data-op-id]').first()).toBeAttached()

  const start = nav(page).locator('[data-scenario-start]')
  await expect(start).toHaveText('Scenarios')
  await expect(scenarioTitle(page)).toHaveCount(0)
  await openDrawerIfMobile(page)
  await expect(nav(page).getByRole('button', { name: '+ New scenario' })).toHaveCount(0)

  await start.click()
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(nameField(page)).toHaveValue('New scenario')
  await openDrawerIfMobile(page)
  await expect(nav(page).locator('[data-scenario-start]')).toHaveCount(0)
  await expect(scenarioTitle(page)).toBeVisible()
  await openDrawerIfMobile(page)
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(1)
  await openDrawerIfMobile(page)
  await expect(nav(page).getByRole('button', { name: '+ New scenario' })).toBeVisible()
})

test('a pinned scenario is surfaced on the home page', async ({ page }) => {
  await gotoApp(page)
  const card = page.locator('main [data-pinned-card="onboarding"]')
  await expect(card).toContainText('Onboarding')
  await expect(card).toContainText('3 step(s)')
  await expect(card).toContainText('Create a pet, then read it back.')
  await expect(card).toContainText('/pets/{petId}')
  await page.locator('main [data-pinned-scenario="onboarding"]').click()
  await expect(page).toHaveURL(/#\/scenario\/onboarding$/)
})

test('a scenario declared in the config renders its steps, chips and orphan step', async ({
  page,
}) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await nav(page).locator('a[data-scenario-id="onboarding"]').click()
  await expect(page).toHaveURL(/#\/scenario\/onboarding$/)

  await expect(view(page).getByRole('heading', { name: 'Onboarding' })).toBeVisible()
  await expect(view(page)).toContainText('provided')
  await expect(view(page)).toContainText('3 step(s)')
  await expect(view(page)).toContainText('Create a pet, then read it back.')
  await expect(view(page)).toContainText('First we create the pet.')
  await expect(view(page)).toContainText('{{petId}} ← id')
  await expect(step(page, 1).locator('[data-uses-variable="petId"]')).toHaveText(
    '{{petId}} ⇠ step 1',
  )
  await expect(view(page)).toContainText('201')
  await expect(view(page)).toContainText('operation not found')
  await expect(view(page).locator('a[href="#/op/getPet"]')).toBeVisible()

  await expect(view(page).locator('[data-step-marker]')).toHaveCount(3)
  await expect(step(page, 0).locator('[data-step-marker]')).toHaveText('1')
  await expect(step(page, 0).locator('[data-step-request]')).toHaveText('POST /pets')
  await expect(step(page, 1).locator('[data-step-request]')).toHaveText('GET /pets/{{petId}}')
  await expect(step(page, 2).locator('[data-step-request]')).toHaveCount(0)

  await expect(nav(page).locator('a[data-scenario-id="onboarding"]')).toHaveClass(/menu-active/)
  await expect(page.locator('api-try-it-panel')).not.toBeVisible()
})

test('a local scenario is created from the nav and survives a reload', async ({ page }) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await nav(page).getByRole('button', { name: '+ New scenario' }).click()
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(nameField(page)).toHaveValue('New scenario')
  await expect(view(page)).toContainText('local')
  await expect(view(page)).toContainText('no steps yet')

  const hash = new URL(page.url()).hash
  await page.reload()
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(2)
  await expect(nameField(page)).toHaveValue('New scenario')
  expect(new URL(page.url()).hash).toBe(hash)
})

test('scenarios are searchable from the palette', async ({ page }) => {
  await gotoApp(page)
  await page.keyboard.press('Control+k')
  await page.locator('search-palette input[type="search"]').fill('onboarding')
  const hit = page.locator('search-palette a[data-result-id="onboarding"]')
  await expect(hit).toBeVisible()
  await hit.click()
  await expect(page).toHaveURL(/#\/scenario\/onboarding$/)
  await expect(view(page).getByRole('heading', { name: 'Onboarding' })).toBeVisible()
})

test('an unknown scenario id is a plain not-found, not a broken page', async ({ page }) => {
  await gotoApp(page, '#/scenario/nope')
  await expect(page.locator('main')).toContainText('This scenario does not exist.')
})

test('with no local scenario, the capture dropdown offers only the creation entry', async ({
  page,
}) => {
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openCapture(page)

  const menu = tryIt(page).locator('[data-scenario-capture]').first().locator('.dropdown-content')
  await expect(menu.locator('li')).toHaveCount(1)
  await expect(menu).toHaveText('+ New scenario')
})

test('a request is captured from the try-it panel into a new scenario, then reordered', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await panelField(page, 'limit').fill('5')

  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(page.locator('.toast')).toContainText('Step added')
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  await clickNavOp(page, 'listPets')
  await openCapture(page)
  await tryIt(page)
    .locator('[data-scenario-target]:not([data-scenario-target="new"])')
    .first()
    .click()
  await expect(editor(page, 1)).toHaveAttribute('open', '')
  await expect(editor(page, 0)).not.toHaveAttribute('open', '')

  await clickNavOp(page, 'createPet')
  await openCapture(page)
  await tryIt(page)
    .locator('[data-scenario-target]:not([data-scenario-target="new"])')
    .first()
    .click()

  await expect(view(page)).toContainText('3 step(s)')
  await expect(step(page, 0)).toContainText('get')
  await expect(step(page, 2)).toContainText('post')

  await step(page, 2).getByLabel('Move step up').click()
  await expect(step(page, 1)).toContainText('post')
  await page.reload()
  await expect(step(page, 1)).toContainText('post')
})

test('a history entry is pinned into a scenario without leaking the token', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('42')
  await send(page)
  await expectResponded(page)

  const modal = page.locator('request-history-list .modal-box')
  await openHistory(page)
  await expect(modal).toBeVisible()
  const entry = modal.locator('.collapse').first()
  await entry.locator('input[type="checkbox"]').first().check()
  await entry.getByText('Add to a scenario').click()
  await entry.locator('[data-scenario-target="new"]').click()
  await expect(modal).toBeHidden()
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(1)
  await expect(view(page)).not.toContainText('e2e-bearer-token')
})

test('a config scenario is duplicated into an editable local copy', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await view(page).getByRole('button', { name: 'Duplicate' }).click()
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(view(page)).toContainText('local')
  await expect(view(page).getByLabel('Scenario name')).toHaveValue('Copy of Onboarding')

  await view(page).getByLabel('Scenario name').fill('Mon parcours')
  await view(page).getByLabel('Scenario name').blur()
  await expect(nav(page).locator('a[data-scenario-id]').nth(1)).toHaveText('Mon parcours')
  await page.reload()
  await expect(view(page).getByLabel('Scenario name')).toHaveValue('Mon parcours')
})

test('a local scenario and its steps can be deleted', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await view(page).getByRole('button', { name: 'Duplicate' }).click()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)

  await step(page, 0).getByLabel('Step actions').click()
  await step(page, 0).getByText('Remove this step').click()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(2)

  page.on('dialog', (dialog) => dialog.accept())
  await view(page).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page).toHaveURL(/#\/$/)
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(1)
})

test('a step is edited through the real try-it panel', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, '#/scenario/onboarding')
  await view(page).getByRole('button', { name: 'Duplicate' }).click()

  await step(page, 1).getByLabel('Update from the try-it panel').click()
  await expect(page.locator('.toast')).toContainText('Open the step in the try-it panel first')

  await step(page, 1).getByRole('button', { name: 'Open in the try-it' }).click()
  await expect(page).toHaveURL(/#\/op\/getPet$/)
  await expect(panelField(page, 'petId')).toHaveValue('{{petId}}')

  await panelField(page, 'petId').fill('{{otherId}}')
  await page.goBack()
  await step(page, 1).getByLabel('Update from the try-it panel').click()
  await expect(page.locator('.toast')).toContainText('Step updated')

  await step(page, 1).getByRole('button', { name: 'Open in the try-it' }).click()
  await expect(panelField(page, 'petId')).toHaveValue('{{otherId}}')
})

const chainMock = (page) =>
  mockApi(page, (req) =>
    req.method() === 'POST' ? { status: 201, body: { id: 42, name: 'Rex' } } : { status: 200 },
  )

async function localCopyOfOnboarding(page) {
  await gotoApp(page, '#/scenario/onboarding')
  await view(page).getByRole('button', { name: 'Duplicate' }).click()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)
  await step(page, 2).getByLabel('Step actions').click()
  await step(page, 2).getByText('Remove this step').click()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(2)
}

test('running a scenario chains the extracted value into the next step', async ({ page }) => {
  const calls = await chainMock(page)
  await localCopyOfOnboarding(page)

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')

  expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
    'POST /v1/pets',
    'GET /v1/pets/42',
  ])
  await expect(step(page, 0)).toHaveAttribute('data-step-status', 'ok')
  await expect(step(page, 0)).toContainText('201')
  await expect(step(page, 0)).toContainText('petId = 42')
  await expect(step(page, 1)).toHaveAttribute('data-step-status', 'ok')
  await expect(step(page, 1)).toHaveAttribute('data-step-active', '')
  await expect(step(page, 0)).not.toHaveAttribute('data-step-active', /.*/)

  await openHistory(page)
  const modal = page.locator('request-history-list .modal-box')
  await expect(modal.locator('.collapse')).toHaveCount(2)
  await expect(modal.locator('.collapse').first().locator('[data-scenario-badge]')).toBeVisible()
})

test('a failing step stops the run and greys out the rest', async ({ page }) => {
  const calls = await mockApi(page, { status: 500, body: { error: 'boom' } })
  await localCopyOfOnboarding(page)

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('0/2 steps succeeded')
  await expect(step(page, 0)).toHaveAttribute('data-step-status', 'failed')
  await expect(step(page, 0)).toContainText('expected 201, got 500')
  await expect(step(page, 1)).toHaveAttribute('data-step-status', 'skipped')
  await expect(step(page, 1)).toContainText('a previous step stopped the run')
  expect(calls).toHaveLength(1)
})

test('a missing variable is announced before the run, and blocks it', async ({ page }) => {
  const calls = await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('{{unknownVar}}')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  await expect(view(page)).toContainText('Prerequisites')
  await expect(view(page)).toContainText('Missing in this environment: unknownVar')

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('0/1 steps succeeded')
  await expect(step(page, 0)).toHaveAttribute('data-step-status', 'blocked')
  await expect(step(page, 0)).toContainText('missing variable')
  expect(calls).toHaveLength(0)
})

const openExportMenu = (page) => view(page).locator('[data-scenario-export-menu] > summary').click()

test('a scenario travels by link: preview, explicit import, nothing before', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await openExportMenu(page)
  await view(page).getByText('Copy a share link').click()
  await expect(page.locator('.toast')).toContainText('Share link copied')

  const link = await clipboardText(page)
  expect(link).toContain('#/scenario-import?d=')
  expect(link).not.toContain('e2e-bearer-token')

  await page.goto(link)
  await expect(view(page)).toContainText('Import this scenario?')
  await expect(view(page).getByRole('heading', { name: 'Onboarding' })).toBeVisible()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)
  await expect(view(page).getByRole('button', { name: 'Run all' })).toHaveCount(0)
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(1)

  await view(page).locator('[data-import-accept]').click()
  await expect(page).toHaveURL(/#\/scenario\/[0-9a-f-]{36}$/)
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(2)
  await expect(nameField(page)).toHaveValue('Onboarding')
  await page.reload()
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(2)
})

test('a damaged share link is a plain message, never a broken page', async ({ page }) => {
  await gotoApp(page, '#/scenario-import?d=not-base64')
  await expect(page.locator('main')).toContainText('could not be read')
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(1)
})

test('the scenario file round-trips through download and import', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await openExportMenu(page)
  const downloadPromise = page.waitForEvent('download')
  await view(page).getByText('Download the scenario file').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('onboarding.json')

  const path = await download.path()
  const file = JSON.parse(await readFile(path, 'utf8'))
  expect(file).toMatchObject({ format: 'apiglow-scenario', v: 1 })
  expect(file.scenario.steps).toHaveLength(3)

  await openExportMenu(page)
  await view(page).locator('[data-scenario-import]').click()
  await page.locator('input[type="file"]').setInputFiles(path)
  await expect(page.locator('.toast')).toContainText('imported')
  await expect(nav(page).locator('a[data-scenario-id]')).toHaveCount(2)
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)
})

test('a received file is importable on a fresh install, from the empty scenario page', async ({
  page,
}) => {
  await gotoApp(page, '#/scenario/onboarding')
  await expect(view(page).locator('[data-scenario-import-button]')).toHaveCount(0)
  await openExportMenu(page)
  const downloadPromise = page.waitForEvent('download')
  await view(page).getByText('Download the scenario file').click()
  const path = await (await downloadPromise).path()

  await page.goto('/tests/e2e/fixtures/app-inline.html')
  await expect(nav(page).locator('a[data-op-id]').first()).toBeAttached()
  await openDrawerIfMobile(page)
  await expect(nav(page).locator('[data-scenario-import]')).toHaveCount(0)

  await nav(page).locator('[data-scenario-start]').click()
  await closeMobilePanels(page)
  await view(page).locator('[data-scenario-import-button]').click()
  await page.locator('input[type="file"]').setInputFiles(path)
  await expect(page.locator('.toast')).toContainText('imported')
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(3)
})

test('the Arazzo export is downloadable and structurally valid', async ({ page }) => {
  await gotoApp(page, '#/scenario/onboarding')
  await openExportMenu(page)
  const downloadPromise = page.waitForEvent('download')
  await view(page).getByText('Export as Arazzo 1.1').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('onboarding.arazzo.json')

  const doc = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(doc.arazzo).toBe('1.1.0')
  expect(doc.sourceDescriptions[0].url).toContain('/tests/e2e/fixtures/e2e-api.json')
  const [workflow] = doc.workflows
  expect(workflow.steps.map((s) => s.stepId)).toEqual(['createPet', 'getPet', 'removedFromSchema'])
  expect(workflow.steps[0].outputs.petId).toBe('$response.body#/id')
  expect(workflow.steps[1].parameters).toContainEqual({
    name: 'petId',
    in: 'path',
    value: '$steps.createPet.outputs.petId',
  })
})

test('the CI job names the variables it needs and carries none of their values', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('{{token}}')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  const panel = view(page).locator('[data-ci-panel]')
  await panel.locator('summary').click()
  await expect(panel.locator('[data-ci-secrets]')).toContainText('TOKEN')
  const job = await panel.locator('pre').innerText()
  expect(job).toContain('npx @redocly/cli@latest respect')
  expect(job).toContain('--input token="$TOKEN"')
  expect(job).toContain(`TOKEN: \${{ secrets.TOKEN }}`)
  expect(job).not.toContain('tok-123')

  await panel.getByLabel('CI platform').selectOption('gitlab')
  await expect(panel.locator('pre')).toContainText('.gitlab-ci.yml')
  await panel.getByLabel('Arazzo runner').selectOption('arazzo-runner')
  await expect(panel.locator('pre')).toContainText('arazzo-runner execute-workflow')
  expect(await panel.locator('pre').innerText()).not.toContain('tok-123')

  await expect(panel).toContainText('states no Arazzo revision')
})

const editor = (page, index) => step(page, index).locator('[data-step-editor]')

// Each edit goes through IndexedDB, then re-renders the timeline: a faster `fill` would land in a
// field about to be replaced.
async function marked(locator) {
  await locator.evaluate((node) => node.setAttribute('data-settling', ''))
  return () => expect(locator).not.toHaveAttribute('data-settling', '')
}
const pane = (page, index, kind) => editor(page, index).locator(`[data-chain-pane="${kind}"]`)

test('a chained variable is created by clicking a key of the real response', async ({ page }) => {
  const calls = await mockApi(page, (req) =>
    req.method() === 'POST'
      ? { status: 201, body: { id: 42, access_token: 'tok', category: { name: 'dogs' } } }
      : { status: 200 },
  )
  await gotoApp(page)

  await clickNavOp(page, 'createPet')
  await send(page)
  await expectResponded(page)
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('{{petId}}')
  await openCapture(page)
  await tryIt(page)
    .locator('[data-scenario-target]:not([data-scenario-target="new"])')
    .first()
    .click()

  await editor(page, 0).locator('summary').click()
  await expect(editor(page, 0)).toContainText('Last known response')

  const extract = pane(page, 0, 'response').locator('[data-extract-pointer="/id"]')
  const check = pane(page, 0, 'response').locator('[data-assert-pointer="/access_token"]')
  await expect(extract).toHaveAccessibleName('Extract id into a variable')
  await expect(extract.locator('xpath=..')).toHaveAttribute(
    'data-tip',
    'Extract id into a variable',
  )
  await expect(check).toHaveAccessibleName('Check the value of access_token')

  const boxOf = async (pointer) =>
    pane(page, 0, 'response').locator(`[data-extract-pointer="${pointer}"]`).boundingBox()
  expect((await boxOf('/id')).x).toBe((await boxOf('/category/name')).x)

  await expect(pane(page, 0, 'response').locator('[data-assert-pointer="/category"]')).toHaveCount(
    0,
  )

  await extract.click()
  await expect(step(page, 0)).toContainText('{{id}} ← id')
  const name = editor(page, 0).locator('[data-extract-row="0"] input').first()
  await name.fill('petId')
  await name.blur()
  await expect(step(page, 0)).toContainText('{{petId}} ← id')

  await check.click()
  await expect(step(page, 0)).toContainText('access_token = tok')

  await expect(editor(page, 0)).toHaveAttribute('open', '')
  await page.reload()
  await expect(step(page, 0)).toContainText('{{petId}} ← id')

  calls.length = 0
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/v1/pets', '/v1/pets/42'])
})

test('picking a key deep in the list leaves the reader — and the focus — where they were', async ({
  page,
}) => {
  const body = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field${i}`, i]))
  await mockApi(page, { status: 201, body })
  await gotoApp(page)
  await clickNavOp(page, 'createPet')
  await send(page)
  await expectResponded(page)
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  const list = pane(page, 0, 'response').locator('[data-keep-scroll]')
  await expect(list).toBeVisible()
  const key = pane(page, 0, 'response').locator('[data-extract-pointer="/field39"]')
  // Focused, not clicked: some engines do not focus a clicked button.
  await key.focus()
  await key.scrollIntoViewIfNeeded()
  const scrolled = await list.evaluate((node) => node.scrollTop)
  expect(scrolled).toBeGreaterThan(0)

  await page.keyboard.press('Enter')
  await expect(step(page, 0)).toContainText('{{field39}}')
  expect(await list.evaluate((node) => node.scrollTop)).toBe(scrolled)
  await expect(key).toBeFocused()

  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(step(page, 0)).toContainText('field39 = 39')
})

test('an expected status and a manual pointer are editable without any JSON file', async ({
  page,
}) => {
  await mockApi(page, { status: 200, body: [{ id: 1 }] })
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  await editor(page, 0).locator('[data-add-extract]').click()
  const row = editor(page, 0).locator('[data-extract-row="0"] input')
  await row.first().fill('firstId')
  await row.first().blur()
  // Waits for the re-render that follows the write: it would replace the next field while it is
  // being filled.
  await expect(step(page, 0)).toContainText('{{firstId}}')
  await row.nth(1).fill('0.id')
  await row.nth(1).blur()
  await expect(step(page, 0)).toContainText('{{firstId}} ← 0.id')
  await row.nth(1).fill('/0/id')
  await row.nth(1).blur()
  await expect(row.nth(1)).toHaveValue('0.id')

  const status = editor(page, 0).getByLabel('Status', { exact: true })
  await status.fill('201')
  await status.blur()
  await page.reload()
  await expect(step(page, 0)).toContainText('201')

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(step(page, 0)).toContainText('expected 201, got 200')
  await expect(step(page, 0)).toContainText('firstId = 1')
})

test('a query extraction produces its variable and chains', async ({ page }) => {
  const calls = await mockApi(page, (req) =>
    req.method() === 'POST' ? { status: 201, body: { pets: [{ id: 42 }, { id: 99 }] } } : {},
  )
  await gotoApp(page)
  await clickNavOp(page, 'createPet')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('{{petId}}')
  await openCapture(page)
  await tryIt(page)
    .locator('[data-scenario-target]:not([data-scenario-target="new"])')
    .first()
    .click()

  await editor(page, 0).locator('summary').click()
  await editor(page, 0).locator('[data-add-extract]').click()
  const row = () => editor(page, 0).locator('[data-extract-row="0"]')
  const name = () => row().locator('input').first()
  await name().fill('petId')
  await name().blur()

  await row().getByLabel('Value source').selectOption('query')
  const query = () => row().getByLabel('JSONPath ($.data[*])')
  await query().fill('$.pets[*].id')
  await query().blur()

  calls.length = 0
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/v1/pets', '/v1/pets/42'])
})

test('a step timeout fails the step on its own terms, not as a network error', async ({ page }) => {
  await mockApi(page, { status: 200, body: [{ id: 1 }], delayMs: 1500 })
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  const timeout = () => editor(page, 0).getByLabel('Timeout (ms)', { exact: true })
  await timeout().fill('300')
  await timeout().blur()
  await page.reload()
  await editor(page, 0).locator('summary').click()
  await expect(editor(page, 0).getByLabel('Timeout (ms)', { exact: true })).toHaveValue('300')

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(step(page, 0)).toContainText('the step exceeded its timeout')
  await expect(step(page, 0)).not.toContainText('never reached the API')
})

test('a regex check compares the pointed-at value against a pattern', async ({ page }) => {
  await mockApi(page, { status: 200, body: [{ id: 1, name: 'Rex' }] })
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  let settled = await marked(step(page, 0))
  await editor(page, 0).locator('[data-add-assertion]').click()
  await settled()

  const row = () => editor(page, 0).locator('[data-assertion-row="0"]')
  settled = await marked(step(page, 0))
  await row().getByLabel('Comparison').selectOption('regex')
  await settled()

  const path = () => row().getByLabel('Path (data.id)')
  settled = await marked(step(page, 0))
  await path().fill('0.name')
  await path().blur()
  await settled()
  const pattern = () => row().getByLabel('Pattern (^ab.*)')
  await pattern().fill('^R')
  await pattern().blur()
  await expect(step(page, 0)).toContainText('0.name ~ /^R/')

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('1/1 steps succeeded')

  await pattern().fill('ex$')
  await pattern().blur()
  await expect(step(page, 0)).toContainText('0.name ~ /ex$/')
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('1/1 steps succeeded')

  await pattern().fill('^ex')
  await pattern().blur()
  await expect(step(page, 0)).toContainText('0.name ~ /^ex/')
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(step(page, 0)).toContainText('0.name: expected to match /^ex/, got Rex')
})

test('a jsonpath check is written as a query, runs, and names an empty nodelist', async ({
  page,
}) => {
  await mockApi(page, { status: 200, body: [{ id: 1 }] })
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  await editor(page, 0).locator('[data-add-assertion]').click()
  const row = () => editor(page, 0).locator('[data-assertion-row="0"]')
  await expect(row().getByLabel('Path (data.id)')).toBeVisible()
  await row().getByLabel('Comparison').selectOption('matches')
  await expect(row().getByLabel('Path (data.id)')).toHaveCount(0)

  const query = () => row().getByLabel('JSONPath ($.data[*])')
  await query().fill('$[?@.id > 0]')
  await query().blur()
  await expect(step(page, 0)).toContainText('$[?@.id > 0] ?')

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('1/1 steps succeeded')

  await query().fill('$[?@.id > 99]')
  await query().blur()
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('0/1')
  await expect(step(page, 0)).toContainText('$[?@.id > 99] — no node matches this query')
})

test('the declared schema makes the keys clickable before anything is ever sent', async ({
  page,
}) => {
  await mockApi(page, { status: 201, body: { id: 42, name: 'Rex' } })
  await gotoApp(page)
  await clickNavOp(page, 'createPet')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  await expect(editor(page, 0)).toHaveAttribute('open', '')

  await expect(editor(page, 0).locator('[data-chain-tab]')).toHaveCount(0)
  await expect(pane(page, 0, 'schema')).toContainText('Declared response')
  await expect(pane(page, 0, 'schema')).toContainText('201')
  await expect(pane(page, 0, 'schema')).toContainText('id: integer')
  await expect(pane(page, 0, 'schema')).toContainText('status?: "available" | "pending" | "sold"')

  await pane(page, 0, 'schema').locator('[data-extract-pointer="/id"]').click()
  await expect(step(page, 0)).toContainText('{{id}} ← id')

  await pane(page, 0, 'schema').locator('[data-assert-pointer="/name"]').click()
  await expect(step(page, 0)).toContainText('name ?')

  await pane(page, 0, 'schema').locator('[data-chain-schema-status]').selectOption('400')
  await expect(pane(page, 0, 'schema')).toContainText('message: string')
  await expect(step(page, 0).locator('.badge', { hasText: '400' })).toHaveCount(0)

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('1/1 steps succeeded')
  await expect(editor(page, 0).locator('[data-chain-tab="response"]')).toHaveClass(/tab-active/)
  await editor(page, 0).locator('[data-chain-tab="schema"]').click()
  await expect(pane(page, 0, 'schema').locator('[data-chain-schema-status]')).toHaveValue('400')
  await pane(page, 0, 'schema').locator('[data-extract-pointer="/message"]').click()
  await expect(pane(page, 0, 'schema')).toBeVisible()
  await expect(step(page, 0)).toContainText('{{message}} ← message')
})

test('an unprovided variable offers where to take it from, from the schema alone', async ({
  page,
}) => {
  await mockApi(page)
  await gotoApp(page)

  await clickNavOp(page, 'createPet')
  await openCapture(page)
  await tryIt(page).locator('[data-scenario-target="new"]').click()

  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('{{petId}}')
  await openCapture(page)
  await tryIt(page)
    .locator('[data-scenario-target]:not([data-scenario-target="new"])')
    .first()
    .click()

  const chip = step(page, 1).locator('[data-uses-variable="petId"]')
  await expect(chip).toContainText('not provided')
  await chip.click()

  const suggestion = step(page, 1).locator('[data-suggest-pointer="/id"]')
  await expect(suggestion).toContainText('declared')
  await suggestion.click()

  await expect(step(page, 0)).toContainText('{{petId}} ← id')
  await expect(step(page, 1).locator('[data-uses-variable="petId"]')).toContainText('step 1')

  const calls = await mockApi(page, (req) =>
    req.method() === 'POST' ? { status: 201, body: { id: 42 } } : { status: 200 },
  )
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/v1/pets', '/v1/pets/42'])
})

const stepper = (page) => page.locator('scenario-stepper')
const stepAction = (page, kind) => stepper(page).locator(`[data-step-action="${kind}"]`)

test('the guided run walks the real try-it panel, step by step', async ({ page }) => {
  const calls = await chainMock(page)
  await localCopyOfOnboarding(page)
  const scenarioHash = new URL(page.url()).hash

  await view(page).getByRole('button', { name: 'Step by step' }).click()

  await expect(page).toHaveURL(/#\/op\/createPet$/)
  await expect(stepper(page)).toContainText('Step 1/2')
  await expect(stepper(page)).toContainText('First we create the pet.')
  expect(calls).toHaveLength(0)
  await expect(tryIt(page).locator('[data-scenario-capture]').first()).toBeHidden()

  await send(page)
  await expectResponded(page)
  await expect(stepper(page)).toContainText('passed')
  await expect(stepper(page)).toContainText('petId = 42')
  await stepAction(page, 'next').click()

  await expect(page).toHaveURL(/#\/op\/getPet$/)
  await expect(stepper(page)).toContainText('Step 2/2')
  await expect(panelField(page, 'petId')).toHaveValue('{{petId}}')
  await send(page)
  await expectResponded(page)
  expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
    'POST /v1/pets',
    'GET /v1/pets/42',
  ])

  await stepAction(page, 'next').click()
  expect(new URL(page.url()).hash).toBe(scenarioHash)
  await expect(stepper(page)).toBeHidden()
  await clickNavOp(page, 'listPets')
  await expect(tryIt(page).locator('[data-scenario-capture]').first()).toBeVisible()
  await page.goBack()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  await expect(step(page, 1)).toHaveAttribute('data-step-status', 'ok')
  await expect(view(page).getByRole('button', { name: /Save 1 variable/ })).toBeVisible()

  await openHistory(page)
  const badge = page
    .locator('request-history-list .modal-box .collapse')
    .first()
    .locator('[data-scenario-badge]')
  await expect(badge).toBeVisible()
  await expect(badge).toHaveAttribute('title', 'Copy of Onboarding')
})

test('a failing step offers retry, and the retry replays only that step', async ({ page }) => {
  let broken = true
  const calls = await mockApi(page, (req) => {
    if (req.method() !== 'POST') return { status: 200 }
    return broken
      ? { status: 500, body: { error: 'boom' } }
      : { status: 201, body: { id: 42, name: 'Rex' } }
  })
  await localCopyOfOnboarding(page)
  await view(page).getByRole('button', { name: 'Step by step' }).click()

  await send(page)
  await expect(stepper(page)).toContainText('failed')
  await expect(stepper(page)).toContainText('expected 201, got 500')
  await expect(stepAction(page, 'next')).toHaveCount(0)
  await expect(stepAction(page, 'continue')).toBeVisible()

  broken = false
  await stepAction(page, 'retry').click()
  await expect(stepper(page)).toContainText('Step 1/2')
  await send(page)
  await expect(stepper(page)).toContainText('passed')
  await stepAction(page, 'next').click()
  await expect(page).toHaveURL(/#\/op\/getPet$/)

  await stepAction(page, 'quit').click()
  await expect(stepper(page)).toBeHidden()
  await expect(step(page, 0)).toHaveAttribute('data-step-status', 'ok')
  await expect(view(page).getByRole('status')).toContainText('1/1 steps succeeded')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2)
})

test('a send on another endpoint during a guided run is not the step’s answer', async ({
  page,
}) => {
  const calls = await chainMock(page)
  await localCopyOfOnboarding(page)
  await view(page).getByRole('button', { name: 'Step by step' }).click()
  await expect(page).toHaveURL(/#\/op\/createPet$/)

  await expect(page.locator('main h1')).toHaveText('Create a pet')
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)
  await expect(stepper(page)).toContainText('Step 1/2')
  await expect(stepper(page)).toContainText('Review the request')
  await expect(stepper(page)).not.toContainText('passed')

  await openHistory(page)
  const firstEntry = page.locator('request-history-list .modal-box .collapse').first()
  await expect(firstEntry.locator('[data-scenario-badge]')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await openTryItIfMobile(page)
  await stepAction(page, 'resume').click()
  await expect(page).toHaveURL(/#\/op\/createPet$/)
  await send(page)
  await expect(stepper(page)).toContainText('passed')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
})

test('the draft left in the try-it panel comes back after a guided run', async ({ page }) => {
  await chainMock(page)
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await clickNavOp(page, 'getPet')
  await openTryItIfMobile(page)
  await panelField(page, 'petId').fill('draft-123')

  await openDrawerIfMobile(page)
  await nav(page).locator('a[data-scenario-id="onboarding"]').click()
  await view(page).getByRole('button', { name: 'Duplicate' }).click()
  await view(page).getByRole('button', { name: 'Step by step' }).click()
  await expect(page).toHaveURL(/#\/op\/createPet$/)
  await stepAction(page, 'quit').click()

  await clickNavOp(page, 'getPet')
  await openTryItIfMobile(page)
  await expect(panelField(page, 'petId')).toHaveValue('draft-123')
})

test('an extracted value can be saved into the environment after the run', async ({ page }) => {
  await chainMock(page)
  await localCopyOfOnboarding(page)

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  await expect(step(page, 0)).toContainText('auth.session = \u2022\u2022\u2022\u2022')
  await expect(step(page, 0)).not.toContainText('auth.session = Rex')

  await view(page)
    .getByRole('button', { name: /Save 1 variable/ })
    .click()
  await expect(page.locator('.toast')).toContainText('1 variable(s) saved in "e2e"')
  await expect(view(page).getByRole('button', { name: /Save 1 variable/ })).toHaveCount(0)

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('apidoc:environments')))
  const variable = stored[0].variables.find((v) => v.name === 'auth.session')
  expect(variable).toMatchObject({ value: 'Rex', sensitive: true })
})

const NO_ENV = '/tests/e2e/fixtures/app-no-env.html'
async function provideBearer(page, { persist }) {
  await expect(stepper(page)).toContainText('Missing variables')
  await stepper(page).locator('[data-missing-var="auth.bearerAuth"]').fill('e2e-bearer-token')
  if (persist) await stepper(page).locator('[data-missing-persist]').check()
  await stepAction(page, 'provide').click()
}

test('with no environment, a provided variable saved on the way creates the one it lands in', async ({
  page,
}) => {
  await chainMock(page)
  await page.goto(`${NO_ENV}#/scenario/onboarding`)
  await view(page).getByRole('button', { name: 'Step by step' }).click()
  await provideBearer(page, { persist: true })

  await expect(stepper(page)).toContainText('Review the request')
  await expect(envTrigger(page)).toContainText('Environment 1')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('apidoc:environments')))
  expect(stored).toHaveLength(1)
  expect(stored[0].name).toBe('Environment 1')
  expect(stored[0].variables).toContainEqual({
    name: 'auth.bearerAuth',
    value: 'e2e-bearer-token',
    sensitive: false,
  })
})

test('with no environment, the report saves its extractions into one it creates', async ({
  page,
}) => {
  await chainMock(page)
  await page.goto(`${NO_ENV}#/scenario/onboarding`)
  await view(page).getByRole('button', { name: 'Duplicate' }).click()
  await step(page, 2).getByLabel('Step actions').click()
  await step(page, 2).getByText('Remove this step').click()
  await expect(view(page).locator('li[data-step-id]')).toHaveCount(2)
  await view(page).getByRole('button', { name: 'Step by step' }).click()
  await provideBearer(page, { persist: false })
  await expect(envTrigger(page)).toContainText('No environment')

  await send(page)
  await expectResponded(page)
  await stepAction(page, 'next').click()
  await expect(panelField(page, 'petId')).toHaveValue('{{petId}}')
  await send(page)
  await expectResponded(page)
  await stepAction(page, 'next').click()
  await expect(stepper(page)).toBeHidden()

  await view(page)
    .getByRole('button', { name: /Save 1 variable/ })
    .click()
  await expect(page.locator('.toast')).toContainText('1 variable(s) saved in "Environment 1"')
  await expect(envTrigger(page)).toContainText('Environment 1')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('apidoc:environments')))
  expect(stored[0].variables).toContainEqual({
    name: 'auth.session',
    value: 'Rex',
    sensitive: true,
  })
})

test('a skipped step offers to type the missing variable instead of a dead end', async ({
  page,
}) => {
  const calls = await chainMock(page)
  await localCopyOfOnboarding(page)
  await view(page).getByRole('button', { name: 'Step by step' }).click()

  await stepAction(page, 'skip').click()
  await expect(stepper(page)).toContainText('Missing variables')
  await expect(stepper(page)).not.toContainText('Define them in the selected environment')

  await stepper(page).locator('[data-missing-var="petId"]').fill('77')
  await stepper(page).locator('[data-missing-persist]').check()
  await stepAction(page, 'provide').click()

  await expect(stepper(page)).toContainText('Step 2/2')
  await expect(stepper(page)).toContainText('Review the request')
  await expect(stepper(page).locator('[data-run-variable="petId"]')).toContainText('{{petId}} = 77')
  await send(page)
  await expectResponded(page)
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/v1/pets/77'])

  await stepAction(page, 'quit').click()
  await openEnvManager(page)
  await expect(page.locator('env-manager .modal-box input[placeholder="name"]').last()).toHaveValue(
    'petId',
  )
})

test('replaying a step updates the run variables instead of keeping the first ones', async ({
  page,
}) => {
  let petId = 42
  await mockApi(page, (req) =>
    req.method() === 'POST' ? { status: 201, body: { id: petId, name: 'Rex' } } : { status: 200 },
  )
  await localCopyOfOnboarding(page)
  await view(page).getByRole('button', { name: 'Step by step' }).click()

  await send(page)
  await expect(stepper(page)).toContainText('petId = 42')

  petId = 99
  await send(page)
  await expect(stepper(page)).toContainText('petId = 99')
  await expect(stepper(page)).not.toContainText('petId = 42')

  await stepAction(page, 'next').click()
  await expect(stepper(page).locator('[data-run-variable="petId"]')).toContainText('{{petId}} = 99')
})

test('“see in history” frames the whole scenario, that step’s entry unfolded', async ({ page }) => {
  await chainMock(page)
  await localCopyOfOnboarding(page)

  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('7')
  await send(page)
  await expectResponded(page)
  await page.goBack()

  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')
  await view(page).getByRole('button', { name: 'Run all' }).click()
  await expect(view(page).getByRole('status')).toContainText('2/2 steps succeeded')

  await step(page, 1).getByRole('button', { name: 'See in history' }).click()
  const entries = page.locator('request-history-list .modal-box .collapse')
  await expect(entries).toHaveCount(4)
  await expect(page.locator('[data-scenario-filter] option:checked')).toHaveText(
    'Copy of Onboarding',
  )
  await expect(entries.first().locator('input[type="checkbox"]').first()).toBeChecked()
  await expect(entries.first()).toContainText('/v1/pets/42')

  await page.locator('[data-scenario-filter]').selectOption('')
  await expect(entries).toHaveCount(5)

  await page.keyboard.press('Escape')
  await openHistory(page)
  await expect(page.locator('request-history-list .modal-box .collapse')).toHaveCount(5)
})

const editBar = (page) => page.locator('scenario-edit-bar')

test('editing a step is an explicit mode in the panel, with its chainable variables', async ({
  page,
}) => {
  await chainMock(page)
  await localCopyOfOnboarding(page)

  await step(page, 1).getByRole('button', { name: 'Open in the try-it' }).click()
  await expect(page).toHaveURL(/#\/op\/getPet$/)

  await expect(editBar(page)).toContainText('Step 2/2')
  await expect(editBar(page)).toContainText('Copy of Onboarding')
  await expect(tryIt(page).locator('[data-scenario-capture]').first()).toBeHidden()
  await expect(editBar(page).locator('[data-insert-variable="petId"]')).toBeVisible()
  await expect(editBar(page).locator('[data-insert-variable="auth.session"]')).toBeVisible()
  await expect(editBar(page).locator('[data-insert-variable="token"]')).toBeVisible()
  await expect(editBar(page).locator('[data-insert-variable="orderId"]')).toHaveCount(0)

  await panelField(page, 'petId').fill('{{auth.session}}')
  await editBar(page).locator('[data-edit-action="save"]').click()
  await expect(page.locator('.toast')).toContainText('Step updated')

  await panelField(page, 'petId').fill('{{nope}}')
  page.once('dialog', (dialog) => dialog.accept())
  await editBar(page).locator('[data-edit-action="close"]').click()
  await expect(page).toHaveURL(/#\/scenario\//)
  await expect(editBar(page)).toBeHidden()
  await expect(step(page, 1).locator('[data-uses-variable="auth.session"]')).toHaveText(
    '{{auth.session}} ⇠ step 1',
  )
  await expect(step(page, 1).locator('[data-uses-variable="nope"]')).toHaveCount(0)
})

test('a guided run takes the panel back from step editing', async ({ page }) => {
  await chainMock(page)
  await localCopyOfOnboarding(page)
  await step(page, 1).getByRole('button', { name: 'Open in the try-it' }).click()
  await expect(editBar(page)).toContainText('Step 2/2')

  await page.goBack()
  await expect(editBar(page)).toBeHidden()

  await view(page).getByRole('button', { name: 'Step by step' }).click()
  await expect(stepper(page)).toContainText('Step 1/2')
  await expect(editBar(page)).toBeHidden()
})

const completion = (page) => page.locator('ul[id^="api-var-complete"]')

test('typing {{ completes the variables resolvable at that point of the scenario', async ({
  page,
}) => {
  await chainMock(page)
  await localCopyOfOnboarding(page)
  await step(page, 1).getByRole('button', { name: 'Open in the try-it' }).click()
  await expect(editBar(page)).toContainText('Step 2/2')

  const field = panelField(page, 'petId')
  await field.fill('')
  await field.pressSequentially('{{')
  await expect(completion(page)).toContainText('{{petId}}')
  await expect(completion(page)).toContainText('step 1')
  await expect(completion(page)).toContainText('{{token}}')

  await field.pressSequentially('pet')
  await expect(completion(page).getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue('{{petId}}')
  await expect(completion(page)).toBeHidden()

  await editBar(page).locator('[data-edit-action="save"]').click()
  await expect(page.locator('.toast')).toContainText('Step updated')
})

test('the completion does not double the braces already typed, and Escape dismisses it', async ({
  page,
}) => {
  await chainMock(page)
  await gotoApp(page, '#/op/getPet')

  const field = panelField(page, 'petId')
  await field.fill('')
  await field.pressSequentially('{{}}')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await field.pressSequentially('tok')
  await expect(completion(page)).toContainText('{{token}}')
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue('{{token}}')

  await field.fill('')
  await field.pressSequentially('{{')
  await expect(completion(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(completion(page)).toBeHidden()
  await expect(tryIt(page)).toBeVisible()
})

test('the completion works in the request body too, where ids are usually chained', async ({
  page,
}) => {
  const calls = await chainMock(page)
  await gotoApp(page, '#/op/createPet')
  const body = tryIt(page).locator('textarea')

  await body.fill('{"name": "')
  await body.pressSequentially('{{tok')
  await expect(completion(page)).toContainText('{{token}}')
  await page.keyboard.press('Enter')
  await body.pressSequentially('"}')
  await expect(body).toHaveValue('{"name": "{{token}}"}')

  await send(page)
  await expectResponded(page)
  expect(JSON.parse(calls[0].body)).toEqual({ name: 'tok-123' })
})

test('the scenario cap refuses in a way the user can act on', async ({ page }) => {
  await page.addInitScript((limit) => {
    const seeded = new Promise((resolve, reject) => {
      const open = indexedDB.open('apidoc-scenarios', 1)
      open.onupgradeneeded = () => {
        const store = open.result.createObjectStore('scenarios', { keyPath: 'id' })
        store.createIndex('specId', 'specId')
        store.createIndex('createdAt', 'createdAt')
      }
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('scenarios', 'readwrite')
        const store = tx.objectStore('scenarios')
        for (let i = 0; i < limit; i++) {
          store.add({
            id: `seed-${i}`,
            name: `Seeded ${i}`,
            steps: [],
            source: 'local',
            specId: 'default',
            createdAt: i,
            updatedAt: i,
          })
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      }
    })
    window.__seeded = seeded
  }, 200)
  await gotoApp(page)
  await page.evaluate(() => window.__seeded)

  await openDrawerIfMobile(page)
  await nav(page).getByRole('button', { name: '+ New scenario' }).click()
  await expect(page.locator('.toast')).toContainText('Limit of 200 scenarios reached')
  expect(new URL(page.url()).hash).not.toMatch(/#\/scenario\//)
})
