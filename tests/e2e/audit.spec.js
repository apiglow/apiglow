import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { clipboardText, gotoApp, gotoFixture, openSettings } from './helpers.js'

const NO_AUDIT_PAGE = '/tests/e2e/fixtures/app-no-audit.html'
const HIDDEN_OPS_PAGE = '/tests/e2e/fixtures/app-hidden-ops.html'
const CONFIGURED_PAGE = '/tests/e2e/fixtures/app-audit-config.html'
const CLEAN_PAGE = '/tests/e2e/fixtures/app-clean.html'
const DUPLICATE_KEY_PAGE = '/tests/e2e/fixtures/app-duplicate-key.html'

const report = (page) => page.locator('audit-report')

test('the settings panel is the only entry point, and it routes to #/audit', async ({ page }) => {
  await gotoApp(page)
  await expect(page.locator('api-nav')).not.toContainText('Schema audit')
  await expect(report(page)).toHaveCount(0)

  await openSettings(page)
  await page.locator('settings-panel [data-audit-open]').click()
  await expect(page.locator('settings-panel .modal-box')).not.toBeVisible()
  expect(new URL(page.url()).hash).toBe('#/audit')
  await expect(report(page).locator('h1')).toHaveText('Schema audit')
})

test('the audit is its own file, fetched on the first visit to #/audit only', async ({ page }) => {
  const fetched = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/audit.js')) fetched.push(request.url())
  })
  await gotoApp(page)
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  expect(fetched).toEqual([])

  await page.evaluate(() => {
    window.location.hash = '#/audit'
  })
  await expect(report(page).locator('li[data-rule-id="parameter-described"]')).toContainText(
    'Parameter without description',
  )
  expect(fetched).toHaveLength(1)
})

test('the report grades the schema and scores each category', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const header = report(page).locator('[data-audit-summary]')
  await expect(header).toContainText('A')
  await expect(header).toContainText('90 / 100')
  await expect(header).toContainText('12 warning(s)')
  await expect(header).toContainText('26 note(s)')
  await expect(header).toContainText('Correctness')
  await expect(header).toContainText('100 %')
  await expect(header).toContainText('Docs readiness')
  await expect(header).toContainText('90 %')
  await expect(header.locator('progress').first()).toHaveAttribute(
    'aria-label',
    'Correctness: 100 %',
  )

  const sections = report(page).locator('section h2')
  await expect(sections).toHaveCount(5)
  await expect(sections.nth(1)).toContainText('Security')
  await expect(sections.nth(2)).toContainText('Documentation')
  await expect(sections.nth(3)).toContainText('Docs readiness')
  await expect(sections.last()).toContainText('Agent readiness')
})

test('the report names the API it graded and offers its schema', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const identity = report(page).locator('[data-audit-identity]')
  await expect(identity.locator('h2')).toHaveText('E2E Test API')
  await expect(identity).toContainText('Version 1.0.0')
  await expect(identity).toContainText('OpenAPI 3.1.0')
  const stats = identity.locator('[data-audit-fact]')
  await expect(stats).toHaveCount(5)
  await expect(stats.filter({ hasText: 'Operations' })).toContainText('6')
  await expect(stats.filter({ hasText: 'Groups' })).toContainText('2')
  await expect(stats.filter({ hasText: 'Webhooks' })).toContainText('2')
  await expect(stats.filter({ hasText: 'Security schemes' })).toContainText('4')
  await expect(stats.filter({ hasText: 'Schemas' })).toBeVisible()
  await expect(identity).not.toContainText('Contact')

  const download = page.waitForEvent('download')
  await identity.getByRole('button', { name: 'Download the OpenAPI file' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.json$/)
})

test('a summary score bar jumps to the section it scores', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const summary = report(page).locator('[data-audit-summary]')
  await expect(summary.locator('[data-audit-jump="correctness"]')).toHaveCount(0)
  const jump = summary.locator('[data-audit-jump="readiness"]')
  const name = jump.locator('.link-primary')
  await expect(name.locator('svg')).toHaveCount(1)
  expect(await name.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('underline')
  await expect(jump).toHaveAccessibleName('Go to Docs readiness')

  await summary.locator('[data-audit-jump="readiness"]').click()
  const section = report(page).locator('[data-audit-category="readiness"]')
  await expect(section).toBeInViewport()
  await expect(section.locator('h2')).toBeFocused()
  expect(new URL(page.url()).hash).toBe('#/audit')
})

test('the report explains its own grades, severities and categories', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const help = report(page).locator('[data-audit-help]')
  await expect(help).toContainText('How to read this report')
  const body = help.locator('.collapse-content')
  await expect(body).toBeHidden()

  await help.locator('summary').click()
  await expect(body).toContainText('≥ 90')
  await expect(body).toContainText('< 50')
  await expect(body).toContainText('an error weighs three times a note')
  await expect(body).toContainText('Deprecation')
  await expect(body).toContainText('Docs readiness')
})

test('findings of the same rule fold into one counted row', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const group = report(page).locator('[data-rule-id="response-example"]')
  await expect(group).toHaveCount(1)
  await expect(group).toContainText('Note')
  await expect(group).toContainText('Success response with no example')
  const chevron = group.locator('summary svg')
  await expect(chevron).toHaveCount(1)
  const count = Number(await group.locator('.badge-ghost').innerText())
  expect(count).toBeGreaterThan(1)
  await expect(group).not.toContainText('has no example, or only placeholders')

  await group.locator('summary').click()
  await expect(group).toContainText('generated from the schema')
  await expect(group.getByText('has no example, or only placeholders')).toHaveCount(count)
  await expect.poll(() => chevron.evaluate((el) => getComputedStyle(el).rotate)).toBe('90deg')
})

test('each category section carries its own counts', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const heading = report(page).locator('[data-audit-category="readiness"] h2')
  await expect(heading).toContainText('Docs readiness')
  await expect(heading).toContainText('90 %')
  await expect(heading).toContainText('2 warning(s)')
  await expect(heading).toContainText('5 note(s)')
  await expect(heading).not.toContainText('error(s)')
})

test('a finding names its rule, its rationale, its fix and where it applies', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const finding = report(page).locator('[data-rule-id="error-responses-documented"]')
  await expect(finding).toContainText('Warning')
  await expect(finding).toContainText('documents no error response')
  const why = finding.locator('details')
  const [rationale, fix] = [why.locator('p').first(), why.locator('p').nth(1)]
  await expect(rationale).toBeHidden()
  await why.locator('summary').click()
  await expect(rationale).toContainText('validation, conflict and permission errors')
  await expect(fix).toContainText('How to fix: Document the 4xx responses')

  const scheme = report(page).locator('[data-rule-id="security-scheme-described"]')
  await scheme.locator('summary').click()
  await expect(scheme).toContainText('components.securitySchemes.')
  await expect(scheme).toContainText('/components/securitySchemes/')
})

test('a finding on a routable operation deep-links to it', async ({ page }) => {
  await gotoApp(page, '#/audit')
  await report(page).locator('[data-rule-id="response-example"] summary').click()
  const link = report(page).locator('a[data-audit-link="getAccount"]').first()
  await expect(link).toHaveText('GET /account')
  await link.click()
  await expect(page.locator('api-endpoint-doc h1')).toHaveText('Account details')
  expect(new URL(page.url()).hash).toBe('#/op/getAccount')
})

test('a finding on a hidden operation gets a badge, not a dead link', async ({ page }) => {
  await gotoFixture(page, `${HIDDEN_OPS_PAGE}#/audit`)
  // `all()` does not wait, and the audit renders its rows several frames later.
  await report(page).locator('li summary').first().waitFor()
  for (const summary of await report(page).locator('li summary').all()) await summary.click()
  const hidden = report(page)
    .locator('[data-audit-finding]')
    .filter({ hasText: 'GET /account' })
    .first()
  await expect(hidden).toContainText('Hidden operation')
  await expect(hidden.locator('a')).toHaveCount(0)
  await expect(report(page).locator('a[data-audit-link="getAccount"]')).toHaveCount(0)
})

test('the hand-offs say the file declares the operations this page hides', async ({ page }) => {
  await gotoFixture(page, HIDDEN_OPS_PAGE)
  await expect(page.locator('main')).toContainText(
    'This file also declares 1 operation(s) this documentation does not show',
  )

  const card = page.locator('details', { hasText: 'Use this API from an AI agent' })
  await card.locator('summary').click()
  await expect(card.getByText('will expose them as tools')).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download llms.txt' }).click()
  const content = await readFile(await (await downloadPromise).path(), 'utf8')
  expect(content).toContain('it declares 1 operation(s) this documentation does not list')

  await page.goto(`${HIDDEN_OPS_PAGE}#/audit`)
  await expect(report(page)).not.toContainText('this documentation does not show')
})

test('a schema with nothing to report gets the empty state, not an empty page', async ({
  page,
}) => {
  await gotoFixture(page, `${CLEAN_PAGE}#/audit`)
  const header = report(page).locator('[data-audit-summary]')
  await expect(header).toContainText('A')
  await expect(header).toContainText('100 / 100')
  await expect(header).toContainText('No finding')
  const identity = report(page).locator('[data-audit-identity]')
  await expect(identity.getByRole('link', { name: 'API team' })).toHaveAttribute(
    'href',
    'mailto:api@e2e.test',
  )
  await expect(identity).toContainText('MIT')
  await expect(report(page).locator('section h2')).toHaveCount(1)
  const empty = report(page).locator('.alert')
  await expect(empty).toContainText('No findings.')
  await expect(empty).toContainText('Every applicable check passes')
})

test('a schema with a syntax error opens, and its audit names the error', async ({ page }) => {
  const reader = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/read-document.js')) reader.push(request.url())
  })
  await gotoFixture(page, DUPLICATE_KEY_PAGE)
  await expect(page.locator('header')).toContainText('E2E Duplicate Key')
  await expect(page.locator('api-nav')).toContainText('List every pet')
  expect(reader).toHaveLength(1)

  await page.evaluate(() => {
    window.location.hash = '#/audit'
  })
  const finding = report(page).locator('li[data-rule-id="document-syntax"]')
  await expect(finding).toContainText(
    'The file is not valid YAML at line 12, column 7: Map keys must be unique',
  )
  const excerpt = finding.getByRole('group', { name: 'Excerpt of the file around line 12' })
  await expect(excerpt.locator('pre[data-prefix="12"]')).toContainText('summary: List every pet')
  await expect(excerpt.locator('pre[data-prefix=""]')).toContainText('^')
})

test('the audit page shows the run in progress, then the report', async ({ page }) => {
  await gotoApp(page, '#/audit')
  const progress = report(page).locator('[data-audit-progress]')
  const summary = report(page).locator('[data-audit-summary]')
  await expect(progress.or(summary)).toBeVisible()
  await expect(summary).toBeVisible()
  await expect(progress).toHaveCount(0)
})

test('the report is copied as Markdown, findings and rationales included', async ({ page }) => {
  await gotoApp(page, '#/audit')
  await report(page).locator('[data-audit-copy]').click()
  const markdown = await clipboardText(page)
  expect(markdown).toContain('# Schema audit — E2E Test API')
  expect(markdown).toContain('**Grade A** — 90 / 100 · Version 1.0.0 · OpenAPI 3.1.0')
  expect(markdown).toMatch(/Generated on \d{4}-\d\d-\d\d \d\d:\d\d:\d\d/)
  expect(markdown).toContain('Operations: 6 · Groups: 2 · Webhooks: 2 · Security schemes: 4')
  expect(markdown).toContain('- Docs readiness: 90 % — 2 warning(s) · 5 note(s)')
  expect(markdown).toContain('## Docs readiness — 90 % · 2 warning(s) · 5 note(s)')
  expect(markdown).toContain(
    '**Note** — The 200 response’s payload has no example, or only placeholders.',
  )
  expect(markdown).toContain('*Why it matters*:')
  await expect(report(page).locator('[data-audit-copy]')).toHaveText('Copied!')
  await expect(page.locator('[data-live-region]')).toHaveText('Report copied to the clipboard.')
})

test('features.audit false removes the block and the route alike', async ({ page }) => {
  await gotoFixture(page, NO_AUDIT_PAGE)
  await openSettings(page)
  await expect(page.locator('settings-panel [data-audit-open]')).toHaveCount(0)
  await expect(page.locator('settings-panel .modal-box')).not.toContainText('Schema audit')

  await gotoFixture(page, `${NO_AUDIT_PAGE}#/audit`)
  await expect(page.locator('main')).toContainText('audit is disabled')
  await expect(report(page)).toHaveCount(0)
})

test('a configured audit says it is graded under a custom rule set', async ({ page }) => {
  const warnings = []
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text())
  })
  await gotoFixture(page, `${CONFIGURED_PAGE}#/audit`)
  await expect(report(page).locator('[data-audit-profile]')).toContainText(
    'Custom rule set1 rule(s) reconfigured, 1 path override(s)',
  )
  const rule = report(page).locator('[data-rule-id="parameter-described"]').first()
  await expect(rule).toContainText('Error')
  expect(warnings.some((text) => text.includes('audit.rules: unknown rule "not-a-rule"'))).toBe(
    true,
  )

  await gotoApp(page, '#/audit')
  await report(page).locator('[data-audit-summary]').waitFor()
  await expect(report(page).locator('[data-audit-profile]')).toHaveCount(0)
})
