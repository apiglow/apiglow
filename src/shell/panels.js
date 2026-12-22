import { el, iconButton, text } from '../components/dom.js'
import { BOLT_SVG, CLOSE_SVG, MENU_SVG } from '../components/icons.js'
import { t } from '../i18n/index.js'
import { readPref, writePref } from '../storage/prefs.js'

const SHEET_DISMISS_PX = 90

const BACKDROP = ':scope > header, :scope > [data-skip-link]'

const DESKTOP_QUERY = '(min-width: 1024px)'

function dragToDismiss(sheet, handle, close) {
  handle.addEventListener('pointerdown', (down) => {
    if (down.pointerType === 'mouse') return
    let offset = 0
    sheet.style.transition = 'none'
    const move = (ev) => {
      offset = Math.max(0, ev.clientY - down.clientY)
      sheet.style.transform = `translateY(${offset}px)`
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      sheet.style.transform = ''
      sheet.style.transition = ''
      if (offset > SHEET_DISMISS_PX) close()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
}

const SIDE_COL_MAX_RATIO = 0.35

function columnResizer(aside, cssVar, prefKey, { defaultWidth, min, max, invert = false }) {
  let width = readPref(prefKey, defaultWidth)
  const ceiling = () =>
    Math.max(min, Math.min(max, Math.round(window.innerWidth * SIDE_COL_MAX_RATIO)))
  const apply = () => aside.style.setProperty(cssVar, `${Math.min(width, ceiling())}px`)
  apply()
  window.addEventListener('resize', apply)
  const handle = el(
    'div',
    'hidden lg:block w-1 shrink-0 cursor-col-resize touch-none bg-base-300/60 hover:bg-primary/50 active:bg-primary transition-colors',
  )
  handle.addEventListener('pointerdown', (down) => {
    down.preventDefault()
    const startX = down.clientX
    const startWidth = Math.min(width, ceiling())
    const move = (ev) => {
      const delta = (ev.clientX - startX) * (invert ? -1 : 1)
      width = Math.min(ceiling(), Math.max(min, startWidth + delta))
      apply()
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      writePref(prefKey, width)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  })
  return handle
}

export function createPanels({
  nav,
  tryIt,
  webhookSim,
  banners = [],
  scenarioActive,
  scenarioOwned,
}) {
  const sheetClose = iconButton('btn btn-ghost btn-sm btn-square', CLOSE_SVG, t('tryit.close'))
  const sheetHandle = el(
    'div',
    'lg:hidden sticky -top-4 z-10 -mx-4 -mt-4 mb-3 px-4 pt-2 pb-3 bg-base-100 border-b border-base-300 touch-none',
    el('div', 'mx-auto mb-2 h-1 w-10 rounded-full bg-base-content/20'),
    el(
      'div',
      'flex items-center justify-between gap-2',
      el('span', 'font-bold', text(t('tryit.title'))),
      sheetClose,
    ),
  )
  const tryItAside = el(
    'aside',
    'api-offcanvas api-sheet w-full lg:w-(--tryit-col) shrink-0 border-t lg:border-t-0 lg:border-s border-base-300 lg:overflow-y-auto scroll-pt-12 lg:scroll-pt-0 p-4 bg-base-200/30 hidden',
    sheetHandle,
    ...banners,
    tryIt,
    webhookSim,
  )
  const tryItResizer = columnResizer(tryItAside, '--tryit-col', 'layout.tryItWidth', {
    defaultWidth: 384,
    min: 300,
    max: 1100,
    invert: true,
  })
  const boltIcon = el('span')
  boltIcon.innerHTML = BOLT_SVG
  const tryItFabBtn = el(
    'button',
    'btn btn-primary btn-lg shadow-lg gap-2',
    boltIcon,
    text(t('tryit.open')),
  )
  tryItFabBtn.type = 'button'
  const tryItFab = el('div', 'fab lg:hidden hidden', tryItFabBtn)

  const navAside = el(
    'aside',
    'api-offcanvas api-drawer bg-base-100 w-full lg:w-(--nav-col) shrink-0 lg:border-e border-base-300 lg:overflow-y-auto scroll-pt-14',
    nav,
  )
  navAside.tabIndex = -1
  const navResizer = columnResizer(navAside, '--nav-col', 'layout.navWidth', {
    defaultWidth: 288,
    min: 200,
    max: 720,
  })

  const scrim = el('div', 'api-scrim lg:hidden')
  const navToggle = iconButton('btn btn-ghost btn-sm btn-square lg:hidden', MENU_SVG, t('nav.open'))
  let openPanel = null
  let tryItAvailable = false
  // daisyUI's .fab has z-index 999, above the scrim: any open panel must hide it.
  function syncFab() {
    const gone = !tryItAvailable || openPanel !== null
    tryItFab.classList.toggle('hidden', gone)
    if (!gone) showFab()
  }

  const desktop = window.matchMedia(DESKTOP_QUERY)
  let inertNodes = []
  const syncInert = () => {
    for (const node of inertNodes) node.inert = false
    inertNodes = []
    if (openPanel === null || desktop.matches) return
    const open = openPanel === 'nav' ? navAside : tryItAside
    const row = open.parentElement
    if (!row) return
    inertNodes = [
      ...[...row.children].filter((node) => node !== open),
      ...(row.parentElement?.querySelectorAll(BACKDROP) ?? []),
    ]
    for (const node of inertNodes) node.inert = true
  }
  desktop.addEventListener('change', syncInert)

  const FAB_KEEP_PX = 96
  const FAB_STEP_PX = 12
  // Anchors and focus moves also scroll the row, without an input event: only the reader's own
  // scroll may hide the FAB.
  const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
  let readerScrolling = false
  let lastScrollTop = 0
  const scrollRow = () => navAside.parentElement
  function showFab() {
    tryItFab.classList.remove('api-fab-away')
    readerScrolling = false
    lastScrollTop = scrollRow()?.scrollTop ?? 0
  }
  const readerScrolls = (event) => {
    if (event.type !== 'keydown' || SCROLL_KEYS.has(event.key)) readerScrolling = true
  }
  for (const type of ['wheel', 'touchstart', 'keydown']) {
    document.addEventListener(type, readerScrolls, { passive: true, capture: true })
  }
  document.addEventListener(
    'scroll',
    (event) => {
      const row = scrollRow()
      if (desktop.matches || !readerScrolling || !row || event.target !== row) return
      const top = row.scrollTop
      const step = top - lastScrollTop
      if (Math.abs(step) < FAB_STEP_PX) return
      lastScrollTop = top
      // Not while focused: `api-fab-away` sets `visibility: hidden`, which drops the focus.
      const away = step > 0 && top > FAB_KEEP_PX && !tryItFab.contains(document.activeElement)
      tryItFab.classList.toggle('api-fab-away', away)
    },
    true,
  )

  const setOpenPanel = (panel) => {
    openPanel = panel
    navAside.classList.toggle('is-open', panel === 'nav')
    tryItAside.classList.toggle('is-open', panel === 'tryit')
    scrim.classList.toggle('is-open', panel !== null)
    navToggle.setAttribute('aria-expanded', String(panel === 'nav'))
    tryItFabBtn.setAttribute('aria-expanded', String(panel === 'tryit'))
    syncFab()
    syncInert()
  }
  const closePanels = ({ restoreFocus = false } = {}) => {
    const trigger = openPanel === 'tryit' ? tryItFabBtn : openPanel === 'nav' ? navToggle : null
    setOpenPanel(null)
    if (restoreFocus) trigger?.focus()
  }
  const setTryItVisible = (visible) => {
    tryItAvailable = visible
    tryItAside.classList.toggle('hidden', !visible)
    tryItResizer.classList.toggle('lg:block', visible)
    syncFab()
  }

  let panelKind = 'none'
  const syncPanels = (kind = panelKind) => {
    panelKind = kind
    tryIt.classList.toggle('hidden', kind !== 'tryit')
    webhookSim.classList.toggle('hidden', kind !== 'webhook')
    setTryItVisible(kind !== 'none' || scenarioActive())
    tryIt.scenarioOwned = scenarioOwned()
  }

  navToggle.addEventListener('click', () => {
    const opening = openPanel !== 'nav'
    setOpenPanel(opening ? 'nav' : null)
    if (opening) navAside.focus()
  })
  tryItFabBtn.addEventListener('click', () => {
    setOpenPanel('tryit')
    sheetClose.focus()
  })
  sheetClose.addEventListener('click', () => closePanels({ restoreFocus: true }))
  scrim.addEventListener('click', () => closePanels({ restoreFocus: true }))
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openPanel) closePanels({ restoreFocus: true })
  })
  dragToDismiss(tryItAside, sheetHandle, () => closePanels({ restoreFocus: true }))

  return {
    navAside,
    navResizer,
    tryItAside,
    tryItResizer,
    scrim,
    navToggle,
    tryItFab,
    setOpenPanel,
    closePanels,
    syncPanels,
  }
}
