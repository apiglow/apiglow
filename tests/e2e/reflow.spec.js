import { expect, test } from '@playwright/test'
import {
  clickNavOp,
  expectResponded,
  gotoApp,
  gotoFixture,
  mockApi,
  openDrawerIfMobile,
  openEnvManager,
  openHistory,
  openSearch,
  openSettings,
  openTryItIfMobile,
  panelField,
  send,
  tryIt,
} from './helpers.js'
import { encodeSetupLink } from '../../src/env/setup-link.js'

const MIN_SHOWN = 0.5

// Rounding, not clipping: between device pixels, `scrollWidth` rounds up where `clientWidth`
// rounds down.
const ROUNDING_PX = 1

const SCROLLPORT = '.api-scrollport'

// A daisyUI collapse caught while opening reports its content as clipped. The deadline covers
// animations that never finish.
const SETTLE_MS = 800

function settle(page) {
  return page.evaluate(async (deadline) => {
    const running = document.getAnimations().map((a) => a.finished.catch(() => {}))
    await Promise.race([
      Promise.all(running),
      new Promise((resolve) => setTimeout(resolve, deadline)),
    ])
  }, SETTLE_MS)
}

function clipReport(page) {
  return page.evaluate(() => {
    const report = []
    for (const node of document.querySelectorAll('body *')) {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName)) continue
      if (node.closest('.sr-only')) continue
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      if (!node.textContent?.trim()) continue
      const clipsX = /hidden|clip/.test(style.overflowX)
      const clipsY = /hidden|clip/.test(style.overflowY)
      const lostX = clipsX ? node.scrollWidth - node.clientWidth : 0
      const lostY = clipsY ? node.scrollHeight - node.clientHeight : 0
      if (lostX <= 1 && lostY <= 1) continue
      if (node.clientWidth <= 0 || node.clientHeight <= 0) continue
      const ratio = (clips, client, scroll) =>
        clips && scroll ? Math.round((100 * client) / scroll) / 100 : 1
      report.push({
        id: `${node.tagName.toLowerCase()}.${node.className.toString().split(' ').slice(0, 3).join('.')} :: ${node.textContent.trim().slice(0, 40).replace(/\s+/g, ' ')}`,
        x: ratio(clipsX, node.clientWidth, node.scrollWidth),
        y: ratio(clipsY, node.clientHeight, node.scrollHeight),
      })
    }
    return report
  })
}

test.describe('reflow at 320 px', () => {
  test.use({ viewport: { width: 320, height: 800 } })

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('apidoc:theme', JSON.stringify('apiglow'))
    })
  })

  const REGIONS = 'main, header, .modal-box, aside.api-offcanvas.is-open'

  async function overflowReport(page, selector) {
    return page.$$eval(
      selector,
      (roots, { exempt, rounding }) =>
        roots
          .filter((root) => root.getClientRects().length > 0)
          .map((root) => {
            const bounds = root.getBoundingClientRect()
            const offenders = []
            for (const node of root.querySelectorAll('*')) {
              const style = getComputedStyle(node)
              if (style.visibility === 'hidden' || style.display === 'none') continue
              const box = node.getBoundingClientRect()
              const past = box.right - bounds.right
              if (past <= 1 || box.width === 0) continue
              let owned = false
              for (let p = node.parentElement; p && p !== root && !owned; p = p.parentElement) {
                owned = /auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)
              }
              if (owned || node.closest(exempt)) continue
              const classes = node.className.toString().split(' ').slice(0, 3).join('.')
              offenders.push(`${node.tagName.toLowerCase()}.${classes} +${Math.round(past)}px`)
            }
            return {
              what: `${root.tagName.toLowerCase()}.${root.className.toString().split(' ')[0]}`,
              past: Math.max(0, root.scrollWidth - root.clientWidth - rounding),
              offenders: offenders.slice(0, 6),
            }
          }),
      { exempt: SCROLLPORT, rounding: ROUNDING_PX },
    )
  }

  async function expectReflows(page) {
    await settle(page)
    const regions = await overflowReport(page, REGIONS)
    expect(regions.length, `no region matched ${REGIONS}`).toBeGreaterThan(0)
    expect(regions.filter((r) => r.past > 0)).toEqual([])
    const clipped = await clipReport(page)
    expect(clipped.filter((c) => Math.min(c.x, c.y) < MIN_SHOWN)).toEqual([])
  }

  test('the home view and the navigation drawer hold 320 px', async ({ page }) => {
    await gotoApp(page)
    await expectReflows(page)
    await openDrawerIfMobile(page)
    await expectReflows(page)
  })

  test('an operation and its try-it hold 320 px, before and after a send', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page)
    await clickNavOp(page, 'listPets')
    await expectReflows(page)
    await openTryItIfMobile(page)
    await expectReflows(page)
    await send(page)
    await expectResponded(page)
    await expectReflows(page)
  })

  test('the history and settings dialogs hold 320 px', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page, '#/op/listPets')
    await send(page)
    await expectResponded(page)
    await openHistory(page)
    const entry = page.locator('request-history-list .collapse').first()
    await entry.locator('input[type="checkbox"]').first().check()
    await expect(entry.locator('.api-scrollport').first()).toBeVisible()
    await expectReflows(page)
    await page.keyboard.press('Escape')
    await openSettings(page)
    await expectReflows(page)
  })

  test('the search palette holds 320 px', async ({ page }) => {
    await gotoApp(page)
    await openSearch(page)
    const palette = page.locator('search-palette input[type="search"]')
    await palette.fill('pet')
    await expect(page.locator('search-palette a[data-index]').first()).toBeVisible()
    await expectReflows(page)
  })

  test('the environment manager holds 320 px', async ({ page }) => {
    await gotoApp(page)
    await openEnvManager(page)
    await expectReflows(page)
  })

  test('a scenario, its step editor and the webhook simulator hold 320 px', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page)
    await openDrawerIfMobile(page)
    await page.locator('api-nav a[data-scenario-id="onboarding"]').click()
    await expect(page.locator('api-scenario-view li[data-step-id]').first()).toBeVisible()
    await expectReflows(page)

    await clickNavOp(page, 'getPet')
    await openTryItIfMobile(page)
    await panelField(page, 'petId').fill('42')
    await tryIt(page).locator('[data-scenario-capture]').first().locator('summary').click()
    await tryIt(page).locator('[data-scenario-target="new"]').click()
    const editor = page.locator('api-scenario-view [data-step-editor]').first()
    await expect(editor.locator('[data-chain-pane]').first()).toBeVisible()
    await expectReflows(page)

    await openDrawerIfMobile(page)
    await page.locator('api-nav a[data-op-id^="webhook-"]').first().click()
    await openTryItIfMobile(page)
    await expect(page.locator('api-webhook-simulator')).toBeVisible()
    await expectReflows(page)
  })

  test('the import dialog and the setup link builder hold 320 px', async ({ page }) => {
    await gotoApp(page)
    await page.getByRole('button', { name: 'Import a request' }).click()
    await page.locator('import-dialog textarea').fill(`curl 'https://api.e2e.test/v1/pets/7'`)
    await expect(page.locator('import-dialog')).toContainText('Open in the try-it')
    await expectReflows(page)
    await page.keyboard.press('Escape')

    await page.locator('[data-setup-builder-open]').click()
    await page.locator('env-setup-builder [data-setup-field="envName"]').fill('Team staging')
    await page.locator('env-setup-builder [data-setup-add-row="variable"]').click()
    await page.locator('env-setup-builder [data-setup-add-row="header"]').click()
    await expectReflows(page)
  })

  test('the setup link preview holds 320 px', async ({ page }) => {
    const encoded = encodeSetupLink({
      name: 'Staging',
      baseUrl: 'https://api.e2e.test/staging',
      color: 'amber',
      variables: [
        { name: 'auth.bearerAuth', value: 'a-token-long-enough-to-need-room', sensitive: true },
        { name: 'tenant', value: 'acme', sensitive: false },
      ],
      defaultHeaders: [{ name: 'X-Tenant', value: 'acme' }],
    })
    await gotoApp(page, `#/?setup=${encoded}`)
    await expect(page.locator('env-setup-dialog .modal-box')).toBeVisible()
    await expectReflows(page)
  })

  test('the schema audit and a docs page hold 320 px', async ({ page }) => {
    await gotoApp(page, '#/audit')
    await expect(page.locator('audit-report h1')).toBeVisible()
    await expectReflows(page)

    await gotoFixture(page, '/tests/e2e/fixtures/app-docs.html#/docs/getting-started')
    await expect(page.locator('main h1')).toBeVisible()
    await expectReflows(page)
  })
})

const TEXT_SPACING = `
  * {
    line-height: 1.5 !important;
    letter-spacing: 0.12em !important;
    word-spacing: 0.16em !important;
  }
  p { margin-bottom: 2em !important; }
`

test.describe('text spacing', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('apidoc:theme', JSON.stringify('apiglow'))
    })
  })

  async function expectSpacingSurvives(page) {
    await settle(page)
    const before = new Map((await clipReport(page)).map((c) => [c.id, c]))
    await page.addStyleTag({ content: TEXT_SPACING })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const lost = (await clipReport(page))
      .filter((c) => {
        const was = before.get(c.id)
        if (c.y < 1 && !(was?.y < 1)) return true
        return c.x < MIN_SHOWN && !(was?.x < MIN_SHOWN)
      })
      .map((c) => {
        const was = before.get(c.id)
        const pct = (r) => `${Math.round(r.x * 100)}%×${Math.round(r.y * 100)}%`
        return `${c.id} — ${pct(c)} shown, was ${was ? pct(was) : 'whole'}`
      })
    expect(lost).toEqual([])
  }

  test('the home view and an operation survive the reader stylesheet', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page)
    await expectSpacingSurvives(page)
    await gotoApp(page, '#/op/listPets')
    await send(page)
    await expectResponded(page)
    await expectSpacingSurvives(page)
  })

  test('the history bodies survive the reader stylesheet', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page, '#/op/listPets')
    await send(page)
    await expectResponded(page)
    await openHistory(page)
    const entry = page.locator('request-history-list .collapse').first()
    await entry.locator('input[type="checkbox"]').first().check()
    await expect(entry.locator('.api-scrollport').first()).toBeVisible()
    await expectSpacingSurvives(page)
  })

  test('the scenario step editor survives the reader stylesheet', async ({ page }) => {
    await mockApi(page)
    await gotoApp(page)
    await clickNavOp(page, 'getPet')
    await openTryItIfMobile(page)
    await panelField(page, 'petId').fill('42')
    await tryIt(page).locator('[data-scenario-capture]').first().locator('summary').click()
    await tryIt(page).locator('[data-scenario-target="new"]').click()
    const editor = page.locator('api-scenario-view [data-step-editor]').first()
    await expect(editor.locator('[data-chain-pane]').first()).toBeVisible()
    await expectSpacingSurvives(page)
  })

  test('a docs page survives the reader stylesheet', async ({ page }) => {
    await gotoFixture(page, '/tests/e2e/fixtures/app-docs.html#/docs/getting-started')
    await expect(page.locator('main h1')).toBeVisible()
    await expectSpacingSurvives(page)
  })

  test('the settings panel and the environment manager survive it', async ({ page }) => {
    await gotoApp(page)
    await openSettings(page)
    await expectSpacingSurvives(page)
    await page.keyboard.press('Escape')
    await openEnvManager(page)
    await expectSpacingSurvives(page)
  })
})
