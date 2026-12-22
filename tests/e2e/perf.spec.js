import { test, expect } from '@playwright/test'

const BUDGET_MS = 1000
const MAX_BLOCKING_TASK_MS = 500

const SEARCH_BUDGET_MS = 200
const DEEP_BODY_BUDGET_MS = 400
const DOCS_PAGE_BUDGET_MS = 400

const HEAVY_PAGE = '/tests/e2e/fixtures/app-perf.html'
const DOCS_HOME_PAGE = '/tests/e2e/fixtures/app-docs.html'

async function watchLongTasks(page) {
  await page.addInitScript(() => {
    window.__longTasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__longTasks.push({
          start: Math.round(entry.startTime),
          duration: Math.round(entry.duration),
        })
      }
    }).observe({ entryTypes: ['longtask'] })
  })
}

const longTasks = (page) => page.evaluate(() => window.__longTasks ?? [])

test('a heavy schema is loaded, rendered and interactive within the budget', async ({
  page,
}, testInfo) => {
  await watchLongTasks(page)

  await page.goto(HEAVY_PAGE)
  // Timed inside the page: Playwright's round-trips alone would take a third of the budget on CI.
  const usableMs = await page.evaluate(async () => {
    const ready = (check) =>
      new Promise((resolve) => {
        const tick = () => {
          const value = check()
          if (value) resolve(value)
          else requestAnimationFrame(tick)
        }
        tick()
      })
    await ready(() => document.querySelector('api-nav a[data-op-id]'))
    const h1 = await ready(() => {
      const el = document.querySelector('main h1')
      return el?.textContent ? el : null
    })
    const firstTitle = h1.textContent
    const link = document.querySelector('api-nav a[data-op-id]')
    const group = link.closest('details')
    if (group && !group.open) group.querySelector('summary').click()
    link.click()
    await ready(() => document.querySelector('main h1')?.textContent !== firstTitle)
    return Math.round(performance.now())
  })
  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  await expect(page.locator('main h1').first()).toBeVisible()

  await expect(page.locator('audit-report')).toHaveCount(0)

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  const detail = `usable=${usableMs}ms worstLongTask=${worst}ms tasks=${JSON.stringify(tasks)}`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(usableMs, detail).toBeLessThan(BUDGET_MS)
  expect(worst, detail).toBeLessThan(MAX_BLOCKING_TASK_MS)
})

test('the schema diff never freezes the page, whenever it runs', async ({ page }, testInfo) => {
  await page.goto(HEAVY_PAGE)
  await page.locator('api-nav a[data-op-id]').first().waitFor({ state: 'attached' })
  await page.waitForTimeout(1500) // lets the reference snapshot get written

  await watchLongTasks(page)
  const startedAt = Date.now()
  await page.reload()
  await page.locator('api-nav a[data-op-id]').first().waitFor({ state: 'attached' })
  await expect(page.locator('main h1').first()).toBeVisible()
  const usableMs = Date.now() - startedAt
  // The diff runs on idle, after the page is usable: this window has to contain it.
  await page.waitForTimeout(3000)

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  const detail = `usable=${usableMs}ms worstLongTask=${worst}ms tasks=${JSON.stringify(tasks)}`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(usableMs, detail).toBeLessThan(BUDGET_MS)
  expect(worst, detail).toBeLessThan(MAX_BLOCKING_TASK_MS)
})

test('the search palette answers within the budget on a heavy schema', async ({
  page,
}, testInfo) => {
  await watchLongTasks(page)
  await page.goto(HEAVY_PAGE)
  await page.locator('api-nav a[data-op-id]').first().waitFor({ state: 'attached' })

  await page.keyboard.press('Control+k')
  const input = page.locator('search-palette input[type="search"]')
  await expect(input).toBeFocused()

  // One `input` event per character, timed inside the page: `fill` hides the per-keystroke cost,
  // and real key presses mostly measure round-trips.
  const answeredMs = await page.evaluate(async () => {
    const field = document.querySelector('search-palette input[type="search"]')
    const query = 'branch protection'
    let total = 0
    for (let i = 1; i <= query.length; i += 1) {
      field.value = query.slice(0, i)
      const startedAt = performance.now()
      field.dispatchEvent(new InputEvent('input', { bubbles: true }))
      total += performance.now() - startedAt
      // One task per keystroke: the blocking cap applies to a single keystroke.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return Math.round(total)
  })
  await expect(page.locator('search-palette a[data-result-id]').first()).toBeVisible()

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  const detail = `answered=${answeredMs}ms worstLongTask=${worst}ms`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(answeredMs, detail).toBeLessThan(SEARCH_BUDGET_MS)
  expect(worst, detail).toBeLessThan(MAX_BLOCKING_TASK_MS)
})

test('a deep request body renders its editors within the budget', async ({ page }, testInfo) => {
  await watchLongTasks(page)
  await page.goto(HEAVY_PAGE)
  await page.locator('api-nav a[data-op-id]').first().waitFor({ state: 'attached' })

  const startedAt = Date.now()
  await page.goto(`${HEAVY_PAGE}#/op/${encodeURIComponent('repos/update')}`)
  await expect(page.locator('main h1')).toBeVisible()
  // A nested field, because the top-level ones are visible while the tree is still unfolding.
  const doc = page.locator('main')
  await expect(
    doc.getByLabel('Try-it value for security_and_analysis.advanced_security.status'),
  ).toBeVisible()
  const renderedMs = Date.now() - startedAt

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  const detail = `rendered=${renderedMs}ms worstLongTask=${worst}ms`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(renderedMs, detail).toBeLessThan(DEEP_BODY_BUDGET_MS)
  expect(worst, detail).toBeLessThan(MAX_BLOCKING_TASK_MS)
})

test('an in-session navigation renders the endpoint doc once', async ({ page }, testInfo) => {
  await page.goto(`${HEAVY_PAGE}#/op/${encodeURIComponent('repos/get')}`)
  await expect(page.locator('main api-endpoint-doc h1')).toBeVisible()

  await page.evaluate(() => {
    const doc = document.querySelector('api-endpoint-doc')
    window.__counts = { docRenders: 0, mainSwaps: 0 }
    // No `subtree`: the try-it sync mutates the doc's descendants without a render.
    new MutationObserver((records) => {
      window.__counts.docRenders += records.length
    }).observe(doc, { childList: true })
    new MutationObserver((records) => {
      window.__counts.mainSwaps += records.length
    }).observe(doc.parentElement, { childList: true })
  })

  await page.evaluate(() => {
    window.location.hash = `#/op/${encodeURIComponent('repos/update')}`
  })
  await expect(
    page
      .locator('main')
      .getByLabel('Try-it value for security_and_analysis.advanced_security.status'),
  ).toBeVisible()
  // Leaves time for an extra render to be counted.
  await page.waitForTimeout(300)

  const counts = await page.evaluate(() => window.__counts)
  testInfo.annotations.push({ type: 'perf', description: JSON.stringify(counts) })
  expect(counts.docRenders, JSON.stringify(counts)).toBe(1)
  expect(counts.mainSwaps, JSON.stringify(counts)).toBe(0)
})

test('the audit of a heavy schema renders as rules, not as thousands of rows', async ({
  page,
}, testInfo) => {
  await watchLongTasks(page)
  const startedAt = Date.now()
  await page.goto(`${HEAVY_PAGE}#/audit`)
  const report = page.locator('audit-report')
  await expect(report.locator('[data-audit-summary]')).toBeVisible()
  const renderedMs = Date.now() - startedAt

  const rows = await report.locator('li[data-rule-id]').count()
  const findings = await report.locator('[data-audit-finding]').count()
  const detail = `rendered=${renderedMs}ms rows=${rows} findings=${findings}`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(rows, detail).toBeGreaterThan(0)
  expect(rows, detail).toBeLessThan(80)
  expect(findings, detail).toBeLessThanOrEqual(rows)

  const largest = report.locator('li[data-rule-id="property-described"]')
  await largest.locator('summary').click()
  expect(await largest.locator('[data-audit-finding]').count()).toBeLessThanOrEqual(50)
  await expect(largest.locator('[data-audit-more]')).toBeVisible()

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  expect(worst, `${detail} worstLongTask=${worst}ms`).toBeLessThan(MAX_BLOCKING_TASK_MS)
})

test('a docs page opens within the budget, a takeover home included', async ({
  page,
}, testInfo) => {
  await watchLongTasks(page)

  const landedAt = Date.now()
  await page.goto(DOCS_HOME_PAGE)
  await expect(page.locator('md-page h1')).toBeVisible()
  await page.locator('api-nav a[data-op-id]').first().waitFor({ state: 'attached' })
  const landingMs = Date.now() - landedAt

  const startedAt = Date.now()
  await page.locator('api-nav a[data-page-slug="pagination"]').click()
  await expect(page.locator('md-page [data-code-tabs] [role="tab"]').first()).toBeVisible()
  const openedMs = Date.now() - startedAt

  const tasks = await longTasks(page)
  const worst = tasks.reduce((max, task) => Math.max(max, task.duration), 0)
  const detail = `landing=${landingMs}ms opened=${openedMs}ms worstLongTask=${worst}ms`
  testInfo.annotations.push({ type: 'perf', description: detail })

  expect(landingMs, detail).toBeLessThan(BUDGET_MS)
  expect(openedMs, detail).toBeLessThan(DOCS_PAGE_BUDGET_MS)
  expect(worst, detail).toBeLessThan(MAX_BLOCKING_TASK_MS)
})
