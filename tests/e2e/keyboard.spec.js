import { expect, test } from '@playwright/test'
import {
  APP_PAGE,
  clickNavOp,
  closeMobilePanels,
  gotoApp,
  isMobileLayout,
  openDrawerIfMobile,
  openTryItIfMobile,
} from './helpers.js'

const FOCUSABLE = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]',
  '[tabindex]',
].join(',')

const PROBE = `
const FOCUSABLE = ${JSON.stringify(FOCUSABLE)}

function tabbable(node) {
  if (node.tabIndex < 0 || node.disabled) return false
  if (node.closest('[inert],[aria-hidden="true"]')) return false
  if (!node.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true })) return false
  return node.getClientRects().length > 0
}

// Ordered: the doc renders <header> elements of its own inside <main>.
const REGIONS = [
  ['dialog[open]', 'dialog'],
  ['aside.api-drawer', 'drawer'],
  ['aside.api-sheet', 'sheet'],
  ['main', 'main'],
  ['header', 'header'],
]

function describe(node) {
  if (!node || node === document.body) return { tag: 'BODY', label: '', where: '' }
  const label = (node.getAttribute('aria-label') || node.textContent || '').replace(/\\s+/g, ' ').trim()
  return {
    tag: node.tagName,
    label: label.slice(0, 48),
    where: REGIONS.find(([selector]) => node.closest(selector))?.[1] ?? '',
    mark: node.dataset.kbdSweep ?? null,
    scrollport: scrollport(node),
  }
}

// Chromium and Firefox make a scrollport focusable on their own, WebKit does not.
function scrollport(node) {
  if (node.tabIndex >= 0) return false
  const cs = getComputedStyle(node)
  return (
    (/auto|scroll/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1) ||
    (/auto|scroll/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1)
  )
}

function holdsFocusable(node) {
  return [...node.querySelectorAll(FOCUSABLE)].some(tabbable)
}

// daisyUI outlines either the control or the block that owns it, hence the walk up.
function focusRing(node) {
  for (let n = node; n && n !== document.body; n = n.parentElement) {
    if (n !== node && !n.matches(':focus-within')) continue
    const cs = getComputedStyle(n)
    if (cs.outlineStyle === 'none') continue
    if (parseFloat(cs.outlineWidth) <= 0) continue
    // daisyUI uses a fully transparent outline as a layout placeholder.
    if (cs.outlineStyle !== 'auto' && invisible(cs.outlineColor)) continue
    return { on: n === node ? 'self' : n.tagName.toLowerCase(), outline: cs.outlineWidth + ' ' + cs.outlineStyle }
  }
  return null
}

function invisible(color) {
  const channels = /^rgba?\\(([^)]*)\\)$/.exec(color)?.[1].split(',')
  return channels?.length === 4 && parseFloat(channels[3]) === 0
}

window.__kbd = {
  mark() {
    const nodes = [...document.querySelectorAll(FOCUSABLE)].filter(tabbable)
    return nodes.map((node, i) => {
      node.dataset.kbdSweep = String(i)
      return describe(node)
    })
  },
  stop() {
    const node = document.activeElement
    const at = describe(node)
    return { ...at, ring: node && node !== document.body ? focusRing(node) : null }
  },
  // Chromium and Firefox focus such a box themselves; in WebKit its content is lost.
  orphanScrollports() {
    return [...document.querySelectorAll('*')]
      .filter((node) => scrollport(node) && !holdsFocusable(node))
      .filter(
        (node) =>
          node.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true }) &&
          node.getClientRects().length > 0,
      )
      .map(describe)
  },
  // Re-queried: a component re-rendered on focus is not the node that was marked.
  missed(reached) {
    const seen = new Set(reached)
    return [...document.querySelectorAll('[data-kbd-sweep]')]
      .filter((node) => tabbable(node) && !seen.has(node.dataset.kbdSweep))
      .map(describe)
  },
}
`

async function installProbe(page) {
  await page.evaluate(PROBE)
}

async function walk(page, steps, key = 'Tab') {
  const stops = []
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press(key)
    stops.push(await page.evaluate(() => window.__kbd.stop()))
  }
  return stops
}

// Forward, then back: Firefox hands the last Tab to its own toolbar, so stops before the starting
// point are only reached backwards.
const SLACK = 8

// Late renders (the scenario store rebuilds the nav after boot) would replace the nodes the sweep
// has marked.
const QUIET_MS = 400
const QUIET_CAP_MS = 6000

async function untilQuiet(page) {
  await page.evaluate(
    ([quiet, cap]) =>
      new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          clearTimeout(timer)
          timer = setTimeout(done, quiet)
        })
        const done = () => {
          clearTimeout(timer)
          clearTimeout(ceiling)
          observer.disconnect()
          resolve()
        }
        let timer = setTimeout(done, quiet)
        const ceiling = setTimeout(done, cap)
        observer.observe(document.body, { childList: true, subtree: true })
      }),
    [QUIET_MS, QUIET_CAP_MS],
  )
}

async function sweep(page) {
  await installProbe(page)
  await untilQuiet(page)
  const expected = await page.evaluate(() => window.__kbd.mark())
  const steps = expected.length + SLACK
  const stops = [...(await walk(page, steps)), ...(await walk(page, steps, 'Shift+Tab'))]
  const reached = stops.map((s) => s.mark).filter((m) => m !== null)
  const missed = await page.evaluate((r) => window.__kbd.missed(r), reached)
  return { expected, stops, missed }
}

const format = (list) => list.map((s) => `${s.where} ${s.tag} “${s.label}”`)

function unexpectedStops(stops) {
  return stops.filter((s) => s.tag !== 'BODY' && s.mark === null && !s.scrollport)
}

function ringless(stops) {
  return stops.filter((s) => s.tag !== 'BODY' && !s.ring)
}

for (const [surface, arrive] of [
  ['the home page', async (page) => await gotoApp(page)],
  [
    'an operation with the try-it open',
    async (page) => {
      await gotoApp(page)
      await clickNavOp(page, 'listPets')
      await openTryItIfMobile(page)
      await expect(page.locator('api-try-it-panel')).toBeVisible()
    },
  ],
]) {
  test(`every visible control on ${surface} is reachable by Tab`, async ({ page }) => {
    await arrive(page)
    const { expected, stops, missed } = await sweep(page)
    expect(expected.length).toBeGreaterThan(10)
    expect({
      missed: format(missed),
      unexpected: format(unexpectedStops(stops)),
    }).toEqual({ missed: [], unexpected: [] })
  })

  test(`focus stays visible at every stop on ${surface}`, async ({ page }) => {
    await arrive(page)
    const { stops } = await sweep(page)
    expect(format(ringless(stops))).toEqual([])
  })

  test(`every scrolling block on ${surface} is keyboard-reachable`, async ({ page }) => {
    await arrive(page)
    await installProbe(page)
    await untilQuiet(page)
    expect(format(await page.evaluate(() => window.__kbd.orphanScrollports()))).toEqual([])
  })
}

test('a scrolling block is a named tab stop with a ring of its own', async ({ page }) => {
  await gotoApp(page)
  await clickNavOp(page, 'listPets')
  await closeMobilePanels(page)
  await installProbe(page)
  await untilQuiet(page)
  const block = page.locator('main pre.api-scrollport').first()
  await expect(block).toHaveAttribute('role', 'group')
  await expect(block).toHaveAttribute('aria-label', /\S/)

  // The return trip is a real Tab press: after a programmatic `focus()`, `:focus-visible` may not
  // match.
  await block.evaluate((node) => node.focus())
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(block).toBeFocused()
  expect((await page.evaluate(() => window.__kbd.stop())).ring).not.toBeNull()
})

const ESCAPE_NAV_BUDGET = 2

async function openDeepLink(page, hash) {
  await page.goto(APP_PAGE + hash)
  await expect(page.locator('main h1')).toBeVisible()
}

async function pressesToContent(page, limit) {
  for (let presses = 0; presses <= limit; presses++) {
    const where = await page.evaluate(() => ({
      inMain: !!document.activeElement?.closest('main'),
      onSkip: document.activeElement?.dataset?.skipLink !== undefined,
    }))
    if (where.inMain) return presses
    await page.keyboard.press(where.onSkip ? 'Enter' : 'Tab')
  }
  return Number.POSITIVE_INFINITY
}

test('the content is one skip link away from a cold start', async ({ page }) => {
  await openDeepLink(page, '#/op/listPets')
  await installProbe(page)

  await page.keyboard.press('Tab')
  const skip = page.locator('[data-skip-link]')
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await expect(skip).toHaveText(/Skip to/i)

  await page.keyboard.press('Enter')
  const landed = await page.evaluate(() => {
    const node = document.activeElement
    return { inMain: !!node?.closest('main'), tag: node?.tagName ?? null }
  })
  expect(landed).toEqual({ inMain: true, tag: 'MAIN' })

  await page.keyboard.press('Tab')
  expect((await page.evaluate(() => window.__kbd.stop())).where).toBe('main')
})

test('reaching the content never costs more than the budget', async ({ page }) => {
  await openDeepLink(page, '#/op/listPets')
  expect(await pressesToContent(page, ESCAPE_NAV_BUDGET + 30)).toBeLessThanOrEqual(
    ESCAPE_NAV_BUDGET,
  )
})

test('the skip link leaves the route alone', async ({ page }) => {
  await openDeepLink(page, '#/op/listPets')
  const before = page.url()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  expect(page.url()).toBe(before)
  await expect(page.locator('main h1')).toHaveText('List all pets')
})

test('below lg the drawer keeps its contents out of the tab order', async ({ page }) => {
  test.skip(!isMobileLayout(page), 'the nav is a drawer only below lg')
  await gotoApp(page)
  await installProbe(page)
  const inOrder = await page.evaluate(() =>
    window.__kbd.mark().filter((entry) => entry.where === 'drawer'),
  )
  expect(format(inOrder)).toEqual([])
})

for (const [panel, region, open] of [
  ['drawer', 'drawer', async (page) => await openDrawerIfMobile(page)],
  [
    'bottom sheet',
    'sheet',
    async (page) => {
      await clickNavOp(page, 'listPets')
      await openTryItIfMobile(page)
      await expect(page.locator('api-try-it-panel')).toBeVisible()
    },
  ],
]) {
  test(`below lg the tab walk never leaves the open ${panel}`, async ({ page }) => {
    test.skip(!isMobileLayout(page), 'the panels are off-canvas only below lg')
    await gotoApp(page)
    await open(page)
    const { expected, stops } = await sweep(page)
    expect(expected.length).toBeGreaterThan(3)
    expect({
      outside: format(expected.filter((entry) => entry.where !== region)),
      walkedOut: format(stops.filter((stop) => stop.tag !== 'BODY' && stop.where !== region)),
    }).toEqual({ outside: [], walkedOut: [] })
  })
}
