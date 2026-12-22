import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import {
  API_BASE,
  THEMES_PAGE,
  clickNavOp,
  closeMobilePanels,
  credentialsCard,
  expectResponded,
  gotoApp,
  gotoFixture,
  isMobileLayout,
  mockApi,
  openAppMenu,
  openDrawerIfMobile,
  openEnvManager,
  openHistory,
  openSearch,
  openSettings,
  openThemeList,
  openTryItIfMobile,
  panelField,
  send,
  tryIt,
} from './helpers.js'
import { encodeSetupLink } from '../../src/env/setup-link.js'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']

const DOCS_PAGE = '/tests/e2e/fixtures/app-docs.html'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('apidoc:theme', JSON.stringify('apiglow'))
  })
})

function scan(page, { exclude = [], contrast = true } = {}) {
  const builder = new AxeBuilder({ page })
    .withTags(TAGS)
    .disableRules(contrast ? [] : ['color-contrast'])
  for (const selector of exclude) builder.exclude(selector)
  return builder.analyze()
}

function violationSummary(results) {
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => `${n.target.join(' ')} — ${n.any?.[0]?.message ?? ''}`),
  }))
}

// A modal still fading in is measured against its backdrop, with a different ratio on every run.
// The deadline covers animations that never finish.
const SETTLE_MS = 800

async function settle(page) {
  await page.evaluate(async (deadline) => {
    const running = document.getAnimations().map((a) => a.finished.catch(() => {}))
    await Promise.race([
      Promise.all(running),
      new Promise((resolve) => setTimeout(resolve, deadline)),
    ])
  }, SETTLE_MS)
}

function logIncomplete(results, where) {
  for (const check of results.incomplete) {
    const nodes = check.nodes.map((n) => `${n.target.join(' ')} — ${n.any?.[0]?.message ?? ''}`)
    console.log(`axe incomplete — ${check.id} @ ${where}: ${nodes.join(' | ')}`)
  }
}

async function expectNoViolations(page, options) {
  await settle(page)
  const results = await scan(page, options)
  logIncomplete(results, page.url().replace(test.info().project.use.baseURL, ''))
  expect(violationSummary(results)).toEqual([])
}

const CONTRAST_FLOOR = 4.5

function contrastRatio(locator) {
  return locator.evaluate((node) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    // Painting on a canvas also converts the computed oklab colors of `-soft` backgrounds to
    // sRGB.
    const paint = (layers) => {
      ctx.clearRect(0, 0, 1, 1)
      for (const layer of ['#ffffff', ...layers]) {
        ctx.fillStyle = layer
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      const channels = [r, g, b].map((v) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
    }
    const backgrounds = []
    for (let el = node; el; el = el.parentElement) {
      backgrounds.unshift(getComputedStyle(el).backgroundColor)
    }
    const background = paint(backgrounds)
    const ink = paint([...backgrounds, getComputedStyle(node).color])
    const [lighter, darker] = background > ink ? [background, ink] : [ink, background]
    return (lighter + 0.05) / (darker + 0.05)
  })
}

test('home view has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await expectNoViolations(page)
})

test('a multi-spec header has no accessibility violations', async ({ page }) => {
  const fixture = '/tests/e2e/fixtures/app-multi.html'
  // The stock themes do not meet the contrast floor.
  await page.route(`**${fixture}`, async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replaceAll('["light", "dark"]', '["apiglow"]')
    await route.fulfill({ response, body })
  })
  await gotoFixture(page, `${fixture}#/s/pets/op/listPets`)
  await expect(page.getByRole('link', { name: /^Pets API/ })).toBeVisible()
  await expectNoViolations(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await expectNoViolations(page)
})

test('a custom-theme install has no accessibility violations', async ({ page }) => {
  await gotoFixture(page, THEMES_PAGE)
  await openThemeList(page)
  await expectNoViolations(page, { contrast: false })
})

test('the dark half of the pair holds the same contrast floor', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('apidoc:theme', JSON.stringify('apiglow-dark'))
  })
  await gotoApp(page)
  await expectNoViolations(page)
  await clickNavOp(page, 'listPets')
  await expect(page.locator('api-endpoint-doc h1')).toBeVisible()
  await expectNoViolations(page)

  await gotoFixture(page, '/tests/e2e/fixtures/app-32.html')
  await clickNavOp(page, 'streamPets')
  await expect(credentialsCard(page)).toContainText('missing')
  await expectNoViolations(page)

  await clickNavOp(page, 'findPets')
  await expect(page.locator('main header .badge', { hasText: 'Beta' })).toBeVisible()
  await expectNoViolations(page)

  await closeMobilePanels(page)
  await page.getByRole('button', { name: 'Import a request' }).click()
  await page.locator('import-dialog textarea').fill(`curl -X PURGE 'https://api.e2e.test/v3/pets'`)
  const candidateBadge = page.locator('import-dialog .badge', { hasText: 'PURGE' })
  await expect(candidateBadge).toBeVisible()
  await expectNoViolations(page)
  expect(await contrastRatio(candidateBadge)).toBeGreaterThanOrEqual(CONTRAST_FLOOR)
})

test('a nested tag nav and its label badges have no accessibility violations', async ({ page }) => {
  await gotoFixture(page, '/tests/e2e/fixtures/app-32.html')
  await clickNavOp(page, 'streamPets')
  await expect(page.locator('api-endpoint-doc h1')).toBeVisible()
  await expectNoViolations(page)
  await clickNavOp(page, 'findPets')
  await expect(page.locator('main header .badge', { hasText: 'Partners' })).toBeVisible()
  await expectNoViolations(page)
})

test('operation doc has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await expect(page.locator('api-endpoint-doc h1')).toBeVisible()
  await expectNoViolations(page)
})

test('try-it panel and its response have no accessibility violations', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await expect(tryIt(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible()
  await expectNoViolations(page)

  await send(page)
  await expectResponded(page)
  await expectNoViolations(page)
})

test('the host-credentials cartouche has no accessibility violations', async ({ page }) => {
  await gotoFixture(page, '/tests/e2e/fixtures/app-host-credentials.html')
  await clickNavOp(page, 'listPets')
  const card = credentialsCard(page)
  await expect(card).toContainText('Ready')
  await card.locator('summary').click()
  await expect(card.getByRole('button', { name: 'Refresh credentials' })).toBeVisible()
  await expectNoViolations(page)
})

test('the announcement strip has no accessibility violations', async ({ page }) => {
  await gotoFixture(page, '/tests/e2e/fixtures/app-announcements.html')
  const strip = page.locator('[data-announcements]')
  await expect(strip).toBeVisible()
  await expectNoViolations(page)
  // axe answers `incomplete` for every ratio on this page, so the sweep above does not check
  // contrast here.
  for (const inside of ['a', 'code']) {
    expect(await contrastRatio(strip.locator(inside).first())).toBeGreaterThanOrEqual(
      CONTRAST_FLOOR,
    )
  }
})

test('history dialog has no accessibility violations', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expectResponded(page)
  await openHistory(page)
  await expect(page.locator('request-history-list .modal-box')).toBeVisible()
  await expectNoViolations(page)
})

test('settings panel has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openSettings(page)
  await expectNoViolations(page)
})

test('the user-overlay badge and editor have no accessibility violations', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'apidoc:user-overlay',
      JSON.stringify({
        overlay: '1.1',
        info: { title: 'Local fixes', version: '1.0.0' },
        actions: [{ target: "$.paths['/pets'].get", update: { summary: 'Patched' } }],
      }),
    )
  })
  await gotoApp(page)
  await expectNoViolations(page)

  await page.getByRole('button', { name: 'Patched schema' }).click()
  await page.locator('settings-panel [data-user-overlay-check]').click()
  await expect(page.locator('settings-panel [data-user-overlay-report]')).toContainText('1 node(s)')
  await expectNoViolations(page)
})

test('import dialog has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await page.getByRole('button', { name: 'Import a request' }).click()
  await expect(page.locator('import-dialog .modal-box')).toBeVisible()
  await page.locator('import-dialog textarea').fill(`curl 'https://api.e2e.test/v1/pets/7'`)
  await expect(page.locator('import-dialog')).toContainText('Open in the try-it')
  await expectNoViolations(page)
})

test('the insight strip has no accessibility violations', async ({ page }) => {
  await mockApi(page, {
    headers: {
      'ratelimit-limit': '100',
      'ratelimit-remaining': '7',
      'ratelimit-reset': '30',
      etag: 'W/"pets-p1"',
      'x-request-id': 'req-42',
    },
  })
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(tryIt(page).locator('[data-insight-strip]')).toBeVisible()
  await expectNoViolations(page)
})

test('About dialog has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openAppMenu(page)
  await page.locator('[data-menu-about]').click()
  await expect(page.locator('about-dialog .modal-box')).toBeVisible()
  await expectNoViolations(page)
})

test('schema audit page has no accessibility violations', async ({ page }) => {
  await gotoApp(page, '#/audit')
  await expect(page.locator('audit-report h1')).toBeVisible()
  await expectNoViolations(page)
})

test('the local-metrics surfaces have no accessibility violations', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await send(page)
  await expect(page.locator('main section#recent')).toBeVisible()
  await expectNoViolations(page)
  await gotoApp(page, '#/overview')
  await expect(page.locator('main [data-most-used]').first()).toBeVisible()
  await expectNoViolations(page)
})

test('the generated first-call page has no accessibility violations', async ({ page }) => {
  await gotoFixture(page, '/tests/e2e/fixtures/app-onboarding.html#/first-call')
  await expect(page.locator('main ol')).toBeVisible()
  await expectNoViolations(page)
})

test('scenario view has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await page.locator('api-nav a[data-scenario-id="onboarding"]').click()
  await expect(page.locator('api-scenario-view li[data-step-id]').first()).toBeVisible()
  await expectNoViolations(page)
})

test('webhook simulator has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await page.locator('api-nav a[data-op-id^="webhook-"]').first().click()
  await openTryItIfMobile(page)
  await expect(page.locator('api-webhook-simulator')).toBeVisible()
  await expectNoViolations(page)
})

test('a scenario run announces its verdict', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await page.locator('api-nav a[data-scenario-id="onboarding"]').click()
  await page.locator('api-scenario-view').getByRole('button', { name: 'Run all' }).click()
  await expect(page.locator('[data-live-region]')).toContainText(/steps succeeded/)
})

test('a scenario run keeps the keyboard on the button that started it', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await openDrawerIfMobile(page)
  await page.locator('api-nav a[data-scenario-id="onboarding"]').click()
  const run = page.locator('api-scenario-view').getByRole('button', { name: 'Run all' })
  await run.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-live-region]')).toContainText(/steps succeeded/)
  await expect(
    page.locator('api-scenario-view').getByRole('button', { name: 'Run all' }),
  ).toBeFocused()
})

test('a failed send announces the diagnosis, not just the failure', async ({ page }) => {
  await gotoApp(page, '#/op/listPets')
  await send(page)
  await expect(page.locator('[data-live-region]')).toContainText(
    'Request failed at network level — no HTTP response was received. Most likely: the server is unreachable.',
  )
  await expectNoViolations(page)
})

test('a send leaves the keyboard on Send, and says how it went', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await openTryItIfMobile(page)
  const sendBtn = tryIt(page).getByRole('button', { name: 'Send', exact: true })
  await sendBtn.focus()
  await page.keyboard.press('Enter')
  await expectResponded(page)
  await expect(sendBtn).toBeFocused()
  await expect(page.locator('[data-live-region]')).toContainText(/Response 200\b/)
})

test('a webhook send leaves the keyboard on Send, and says how it went', async ({ page }) => {
  await mockApi(page, { status: 200, body: { ok: true } })
  await gotoApp(page, '#/op/webhook-post-petadopted')
  await openTryItIfMobile(page)
  const sim = page.locator('api-webhook-simulator')
  await sim.getByLabel('Receiver URL').fill(`${API_BASE}/hooks/receiver`)
  const sendBtn = sim.locator('button', { hasText: 'Send event' })
  await sendBtn.focus()
  await page.keyboard.press('Enter')
  await expect(sim).toContainText('200')
  await expect(sendBtn).toBeFocused()
  await expect(page.locator('[data-live-region]')).toContainText(/Response 200\b/)
})

test('the search palette is reachable by keyboard and returns focus on close', async ({ page }) => {
  await gotoApp(page)
  const opener = page.getByRole('button', { name: /Search the docs/ })
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.locator('search-palette dialog')
  await expect(dialog).toBeVisible()
  await expectNoViolations(page)
  await expect(page.locator('search-palette input[type="search"]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  if (!isMobileLayout(page)) await expect(opener).toBeFocused()
})

test('the live region follows a dialog into the top layer', async ({ page }) => {
  await gotoApp(page)
  await openSearch(page)
  const dialog = page.locator('search-palette dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-live-region]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('body > [data-live-region]')).toHaveCount(1)
})

test('the palette names the result the arrows land on', async ({ page }) => {
  await gotoApp(page)
  await openSearch(page)
  const input = page.locator('search-palette input[type="search"]')
  await input.fill('pet')
  await expect(page.locator('[data-live-region]')).toContainText(/result/)
  const options = page.locator('search-palette [role="listbox"] [role="option"]')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  await expect(input).toHaveAttribute(
    'aria-activedescendant',
    await options.first().evaluate((n) => n.id),
  )
  await page.keyboard.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(input).toHaveAttribute(
    'aria-activedescendant',
    await options.nth(1).evaluate((n) => n.id),
  )
})

test('a reader who asked for less motion gets the state without the movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await gotoApp(page)
  await openSearch(page)
  const box = page.locator('search-palette dialog .modal-box')
  await expect(box).toBeVisible()
  const motion = await box.evaluate((el) => {
    const style = getComputedStyle(el)
    return {
      properties: style.transitionProperty,
      translate: style.translate,
      scale: style.scale,
    }
  })
  expect(motion.properties).toBe('opacity')
  expect(motion.translate).toBe('0px')
  expect(motion.scale).toBe('1')

  const rail = page.locator('api-nav .menu li > a').first()
  const railMotion = () => rail.evaluate((el) => getComputedStyle(el).transitionProperty)
  expect(await railMotion()).toBe('none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await railMotion()).toContain('box-shadow')
})

test('focus never disappears behind the sticky nav header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 })
  await gotoApp(page)
  await page.evaluate(() => {
    for (const details of document.querySelectorAll('api-nav details')) details.open = true
  })
  const links = page.locator('api-nav .menu a')
  const count = await links.count()
  const covered = []
  for (let i = count - 1; i >= 0; i--) {
    await links.nth(i).focus()
    const hidden = await page.evaluate(() => {
      const node = document.activeElement
      const rect = node.getBoundingClientRect()
      const header = document.querySelector('api-nav .sticky').getBoundingClientRect()
      const overlap =
        Math.min(rect.bottom, header.bottom) - Math.max(rect.top, header.top) >= rect.height &&
        Math.min(rect.right, header.right) - Math.max(rect.left, header.left) > 0
      return overlap ? node.textContent.trim().slice(0, 40) : null
    })
    if (hidden) covered.push(hidden)
  }
  expect(covered).toEqual([])
})

test('response tabs answer to arrow keys', async ({ page }) => {
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await closeMobilePanels(page)
  const tabs = page.locator('api-endpoint-doc [role="tablist"] [role="tab"]')
  // `count()` does not retry: the doc renders after the nav click.
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  const count = await tabs.count()
  expect(count).toBeGreaterThan(1)
  await expect(tabs.nth(1)).toHaveAttribute('tabindex', '-1')

  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toBeFocused()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.first()).toHaveAttribute('tabindex', '-1')
  await page.keyboard.press('End')
  await expect(tabs.nth(count - 1)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.first()).toBeFocused()
})

test('a blocked send announces the reason and focuses the offending field', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'getPet')
  const idField = panelField(page, 'petId')
  await idField.fill('{{nope}}')
  await send(page)
  await expect(tryIt(page).locator('.alert-error')).toContainText('nope')
  await expect(idField).toBeFocused()
  await expect(page.locator('[data-live-region]')).toContainText('nope')
})

test('the environment manager has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openEnvManager(page)
  await expectNoViolations(page)
})

test('sharing an environment as a link has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openEnvManager(page)
  await page.locator('env-manager [data-env-share]').click()
  await page.locator('env-share-dialog [data-setup-pick="auth.bearerAuth"]').check()
  await expectNoViolations(page)
})

test('the setup link builder has no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await page.locator('[data-setup-builder-open]').click()
  await page.locator('env-setup-builder [data-setup-field="envName"]').fill('Team staging')
  await page.locator('env-setup-builder [data-setup-add-row="variable"]').click()
  await page.locator('env-setup-builder [data-setup-add-row="header"]').click()
  await page.locator('env-setup-builder [data-setup-sensitive]').check()
  await expectNoViolations(page)
})

test('the setup link preview has no accessibility violations', async ({ page }) => {
  const encoded = encodeSetupLink({
    name: 'Staging',
    baseUrl: 'https://api.e2e.test/staging',
    color: 'amber',
    variables: [
      { name: 'auth.bearerAuth', value: 'a-token', sensitive: true },
      { name: 'tenant', value: 'acme', sensitive: false },
    ],
    defaultHeaders: [{ name: 'X-Tenant', value: 'acme' }],
  })
  await gotoApp(page, `#/?setup=${encoded}`)
  await expect(page.locator('env-setup-dialog .modal-box')).toBeVisible()
  await expectNoViolations(page)
})

test('the scenario step editor has no accessibility violations', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page)
  await clickNavOp(page, 'getPet')
  await panelField(page, 'petId').fill('42')
  await tryIt(page).locator('[data-scenario-capture]').first().locator('summary').click()
  await tryIt(page).locator('[data-scenario-target="new"]').click()
  const editor = page.locator('api-scenario-view [data-step-editor]').first()
  await expect(editor).toHaveAttribute('open', '')
  await expect(editor.locator('[data-chain-pane]').first()).toBeVisible()
  await expectNoViolations(page)
})

test('the search palette results have no accessibility violations', async ({ page }) => {
  await gotoApp(page)
  await openSearch(page)
  await page.locator('search-palette input[type="search"]').fill('pet')
  await expect(page.locator('search-palette [data-result-id]').first()).toBeVisible()
  await expectNoViolations(page)
})

test('a docs page exercising every feature has no accessibility violations', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await gotoFixture(page, DOCS_PAGE)
  await expectNoViolations(page)

  await page.locator('api-nav a[data-page-slug="pagination"]').click()
  await expect(page.locator('md-page [data-code-tabs] [role="tab"]').first()).toBeVisible()
  await expectNoViolations(page)

  await page.goto(`${DOCS_PAGE}#/page/changelog`)
  await expect(page.locator('md-page .md-changelog h2').first()).toBeVisible()
  await expectNoViolations(page)

  await page.goto(`${DOCS_PAGE}#/page/components`)
  await expect(page.locator('md-page [data-prose-tabs] [role="tab"]').first()).toBeVisible()
  await expectNoViolations(page)

  await page.goto(`${DOCS_PAGE}#/page/variables`)
  await expect(page.locator('md-page [data-var-missing]').first()).toBeVisible()
  await expectNoViolations(page)

  await page.goto(DOCS_PAGE)
  await page.locator('api-nav [data-collapse-groups]').click()
  await expectNoViolations(page)
})

test('the code tablist is one tab stop, arrows moving within it', async ({ page }) => {
  await gotoFixture(page, `${DOCS_PAGE}#/page/pagination`)
  const tabs = page.locator('md-page [data-code-tabs]').first().locator('[role="tab"]')
  await tabs.first().focus()
  await expect(tabs.first()).toHaveAttribute('tabindex', '0')
  await expect(tabs.nth(1)).toHaveAttribute('tabindex', '-1')
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toBeFocused()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'false')
})
