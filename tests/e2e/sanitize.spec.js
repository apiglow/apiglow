import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { clickNavOp, gotoApp, gotoFixture } from './helpers.js'

const PAYLOAD = '<img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> **legit**'

const schemaFixture = () =>
  JSON.parse(readFileSync(new URL('./fixtures/e2e-api.json', import.meta.url), 'utf8'))

async function serveSchema(page, mutate) {
  const schema = schemaFixture()
  mutate(schema)
  await page.route('**/tests/e2e/fixtures/e2e-api.json', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(schema) }),
  )
}

async function expectInert(page, scope) {
  await expect(scope.locator('strong', { hasText: 'legit' }).first()).toBeVisible()
  expect(await page.evaluate(() => window.__xss)).toBeUndefined()
  expect(await page.locator('[onerror]').count()).toBe(0)
  expect(await page.locator('main script, [data-scenario-view] script').count()).toBe(0)
}

test('a remote Markdown page is sanitized', async ({ page }) => {
  await page.route('**/fixtures/getting-started.md', (r) =>
    r.fulfill({ status: 200, contentType: 'text/markdown', body: `# Guide\n\n${PAYLOAD}\n` }),
  )
  await gotoApp(page, '#/page/getting-started')
  await expect(page.locator('main h1')).toContainText('Guide')
  await expectInert(page, page.locator('main'))
})

test('an imported scenario description and step note are sanitized', async ({ page }) => {
  await page.route('**/tests/e2e/fixtures/e2e-scenario.json', async (r) => {
    const doc = JSON.parse(
      readFileSync(new URL('./fixtures/e2e-scenario.json', import.meta.url), 'utf8'),
    )
    doc.scenario.description = PAYLOAD
    doc.scenario.steps[0].note = PAYLOAD
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(doc) })
  })
  await gotoApp(page, '#/scenario/onboarding')
  const view = page.locator('api-scenario-view')
  await expect(view.getByRole('heading', { name: 'Onboarding' })).toBeVisible()
  await expect(view.locator('strong', { hasText: 'legit' })).toHaveCount(2)
  await expectInert(page, view)
})

test('a schema example value is printed, never executed', async ({ page }) => {
  await serveSchema(page, (schema) => {
    const content = schema.paths['/pets'].get.responses['200'].content['application/json']
    content.examples = { hostile: { summary: 'Hostile', value: [{ name: PAYLOAD }] } }
  })
  await gotoApp(page, '#/op/listPets')
  await expect(page.locator('main h1')).toHaveText('List all pets')
  await expect(page.locator('main pre')).toContainText('onerror')
  expect(await page.evaluate(() => window.__xss)).toBeUndefined()
  expect(await page.locator('main [onerror], main img, main script').count()).toBe(0)
})

test('a nested schema property description is sanitized', async ({ page }) => {
  await serveSchema(page, (schema) => {
    schema.components.schemas.Pet.properties.name.description = PAYLOAD
  })
  await gotoApp(page, '#/op/createPet')
  await expect(page.locator('main h1')).toBeVisible()
  await expectInert(page, page.locator('main'))
})

test('the audit page shows schema-derived text without ever building HTML from it', async ({
  page,
}) => {
  await serveSchema(page, (schema) => {
    schema.info.description = PAYLOAD
    schema.paths['/pets'].get.summary = PAYLOAD
  })
  await gotoApp(page, '#/audit')
  await expect(page.locator('audit-report h1')).toBeVisible()
  expect(await page.evaluate(() => window.__xss)).toBeUndefined()
  expect(await page.locator('audit-report [onerror], audit-report script').count()).toBe(0)
})

test('a request body description is sanitized', async ({ page }) => {
  await serveSchema(page, (schema) => {
    schema.paths['/pets'].post.requestBody.description = PAYLOAD
  })
  await gotoFixture(page, '/tests/e2e/fixtures/app.html')
  await clickNavOp(page, 'createPet')
  await expectInert(page, page.locator('main'))
})

test('a description carries no stylesheet and no form control, and keeps inline style', async ({
  page,
}) => {
  await serveSchema(page, (schema) => {
    schema.paths['/pets'].post.description = [
      '<style>body { background: rgb(255, 0, 0) }</style>',
      '<form action="https://evil.example"><input name="password"><textarea></textarea>',
      '<select><option>a</option></select><button>Log in</button></form>',
      '',
      '<span style="color: rgb(1, 2, 3)">tinted</span> **legit**',
      '',
      '- [x] shipped',
      '- [ ] planned',
    ].join('\n')
  })
  await gotoApp(page, '#/op/createPet')
  const main = page.locator('main')
  const md = main.locator('.md-content').filter({ hasText: 'tinted' })
  await expect(md.locator('strong', { hasText: 'legit' })).toBeVisible()
  await expect(
    main.locator('.md-content').locator('style, form, input, textarea, select, option, button'),
  ).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveCSS('background-color', 'rgb(255, 0, 0)')
  await expect(md.locator('span', { hasText: 'tinted' })).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expect(md.locator('li', { hasText: 'shipped' })).toContainText('☑ shipped')
  await expect(md.locator('li', { hasText: 'planned' })).toContainText('☐ planned')
})
