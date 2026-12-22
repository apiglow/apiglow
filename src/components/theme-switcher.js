import { t } from '../i18n/index.js'
import { readPref, writePref } from '../storage/prefs.js'
import { menuSectionHeading } from './app-menu.js'
import { el, icon, text } from './dom.js'
import { CHECK_MARK_SVG_SM, CHEVRON_SVG_SM, PALETTE_SVG } from './icons.js'

const THEME_KEY = 'theme'
const SYSTEM = 'system'

const THEME_PAIRS = [
  ['apiglow', 'apiglow-dark'],
  ['light', 'dark'],
]

const DISPLAY_NAMES = { apiglow: 'ApiGlow', 'apiglow-dark': 'ApiGlow Dark' }

function systemPair(available) {
  const pair = THEME_PAIRS.find(([l, d]) => available.includes(l) && available.includes(d))
  return pair ? { light: pair[0], dark: pair[1] } : null
}

function paletteDisclosure(menu, count) {
  const caret = icon(CHEVRON_SVG_SM, 'shrink-0 transition-transform')
  const toggle = el(
    'button',
    'flex w-full items-center gap-1 rounded-box px-2 py-1 text-xs text-subtle hover:bg-base-200',
    caret,
    el('span', 'grow text-start', text(t('theme.palettes', { n: count }))),
  )
  toggle.type = 'button'
  toggle.dataset.themePalettes = ''
  toggle.setAttribute('aria-expanded', 'false')
  const box = el('div', 'hidden', menu)
  toggle.addEventListener('click', () => {
    const open = !box.classList.toggle('hidden')
    toggle.setAttribute('aria-expanded', String(open))
    caret.classList.toggle('rotate-180', open)
  })
  return [toggle, box]
}

const DARK_SCHEME = window.matchMedia('(prefers-color-scheme: dark)')

function resolveSystemTheme(available) {
  const { light, dark } = systemPair(available)
  return DARK_SCHEME.matches ? dark : light
}

export function resolveThemeChoice({ available, fallback }) {
  const stored = readPref(THEME_KEY)
  if (stored === SYSTEM && systemPair(available)) return SYSTEM
  if (available.includes(stored)) return stored
  if (fallback === SYSTEM) return systemPair(available) ? SYSTEM : (available[0] ?? 'light')
  return fallback
}

export function resolveInitialTheme({ available, fallback }) {
  const choice = resolveThemeChoice({ available, fallback })
  return choice === SYSTEM ? resolveSystemTheme(available) : choice
}

export function followSystemTheme({ available, fallback }) {
  DARK_SCHEME.addEventListener('change', () => {
    if (resolveThemeChoice({ available, fallback }) !== SYSTEM) return
    document.documentElement.dataset.theme = resolveSystemTheme(available)
  })
}

function themePreview(theme) {
  const box = el(
    'span',
    'flex shrink-0 items-center gap-px rounded-sm border border-base-content/15 bg-base-100 p-0.5',
    el('span', 'size-2 rounded-xs bg-primary'),
    el('span', 'size-2 rounded-xs bg-secondary'),
    el('span', 'size-2 rounded-xs bg-accent'),
  )
  box.dataset.theme = theme
  return box
}

class ThemeSwitcher extends HTMLElement {
  #available = []
  #current = null

  set themes({ available, current }) {
    this.#available = available
    this.#current = current
    if (this.isConnected) this.#render()
  }

  connectedCallback() {
    if (this.#available.length) this.#render()
  }

  #pairFor() {
    const home = THEME_PAIRS.find(
      ([light, dark]) =>
        (light === this.#current || dark === this.#current) &&
        this.#available.includes(light) &&
        this.#available.includes(dark),
    )
    return home ? { light: home[0], dark: home[1] } : systemPair(this.#available)
  }

  #modeOf() {
    if (this.#current === SYSTEM) return 'system'
    for (const [light, dark] of THEME_PAIRS) {
      if (this.#current === light) return 'light'
      if (this.#current === dark) return 'dark'
    }
    return null
  }

  #render() {
    if (this.#available.length < 2) {
      this.replaceChildren()
      return
    }
    const items = new Map()
    const modeButtons = new Map()
    const pick = (key, theme) => {
      this.#current = key
      document.documentElement.dataset.theme = theme
      writePref(THEME_KEY, key)
      this.#syncActive(items)
      this.#syncMode(modeButtons)
    }
    const menu = el(
      'ul',
      // daisyUI menus are `column wrap`: without `flex-nowrap`, a long list spreads into columns
      // instead of scrolling.
      'menu w-full flex-nowrap max-h-56 overflow-y-auto p-0',
    )

    const entry = ({ key, label, preview, apply }) => {
      const check = icon(CHECK_MARK_SVG_SM, 'shrink-0')
      const btn = el(
        'button',
        'flex items-center gap-2 text-sm',
        preview,
        el('span', 'grow truncate capitalize', text(label)),
        check,
      )
      btn.type = 'button'
      btn.addEventListener('click', () => pick(key, apply()))
      items.set(key, { btn, check })
      menu.append(el('li', '', btn))
    }

    for (const theme of this.#available)
      entry({
        key: theme,
        label: DISPLAY_NAMES[theme] ?? theme,
        preview: themePreview(theme),
        apply: () => theme,
      })
    this.#syncActive(items)

    let modeRow = null
    const pair = systemPair(this.#available)
    if (pair) {
      const modes = [
        {
          id: 'light',
          label: t('theme.mode.light'),
          choice: () => ({ key: this.#pairFor().light, theme: this.#pairFor().light }),
        },
        {
          id: 'dark',
          label: t('theme.mode.dark'),
          choice: () => ({ key: this.#pairFor().dark, theme: this.#pairFor().dark }),
        },
        {
          id: 'system',
          label: t('theme.system'),
          choice: () => ({ key: SYSTEM, theme: resolveSystemTheme(this.#available) }),
        },
      ]
      modeRow = el('div', 'join w-full')
      for (const mode of modes) {
        const btn = el('button', 'btn btn-xs join-item grow', text(mode.label))
        btn.type = 'button'
        btn.dataset.mode = mode.id
        btn.addEventListener('click', () => {
          const { key, theme } = mode.choice()
          pick(key, theme)
        })
        modeButtons.set(mode.id, btn)
      }
      modeRow.append(...modeButtons.values())
      this.#syncMode(modeButtons)
    }

    this.replaceChildren(
      el(
        'div',
        'flex flex-col gap-1',
        menuSectionHeading(PALETTE_SVG, t('theme.label')),
        modeRow,
        ...(modeRow ? paletteDisclosure(menu, this.#available.length) : [menu]),
      ),
    )
  }

  #syncActive(items) {
    for (const [key, { btn, check }] of items) {
      const active = key === this.#current
      btn.classList.toggle('menu-active', active)
      check.classList.toggle('invisible', !active)
      if (active) btn.setAttribute('aria-current', 'true')
      else btn.removeAttribute('aria-current')
    }
  }

  #syncMode(modeButtons) {
    const mode = this.#modeOf()
    for (const [id, btn] of modeButtons) {
      const active = id === mode
      btn.classList.toggle('btn-active', active)
      btn.setAttribute('aria-pressed', String(active))
    }
  }
}

if (!customElements.get('theme-switcher')) customElements.define('theme-switcher', ThemeSwitcher)
