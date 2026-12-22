import { currentLanguage, t } from '../i18n/index.js'
import { readPref, writePref } from '../storage/prefs.js'
import { menuSectionHeading } from './app-menu.js'
import { el, icon, text } from './dom.js'
import { CHECK_MARK_SVG_SM, GLOBE_SVG } from './icons.js'

const LANG_KEY = 'language'
const BROWSER = 'browser'

function browserLanguage(available) {
  const primary = (tag) => String(tag).split('-')[0].toLowerCase()
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    if (!tag) continue
    const exact = available.find((code) => code.toLowerCase() === String(tag).toLowerCase())
    if (exact) return exact
    const loose = available.find((code) => primary(code) === primary(tag))
    if (loose) return loose
  }
  return null
}

export function resolveLanguageChoice({ available, fallback }) {
  const stored = readPref(LANG_KEY)
  if (stored === BROWSER) return BROWSER
  if (available.includes(stored)) return stored
  return fallback
}

export function resolveInitialLanguage({ available, fallback }) {
  const choice = resolveLanguageChoice({ available, fallback })
  if (choice !== BROWSER) return choice
  return browserLanguage(available) ?? available[0] ?? 'en'
}

function languageName(code) {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)
    if (name && name.toLowerCase() !== code.toLowerCase()) return name
  } catch {
    // `Intl.DisplayNames` throws on a malformed code.
  }
  return code.toUpperCase()
}

const JOIN_MAX = 3

class LangSwitcher extends HTMLElement {
  #available = []
  #current = null
  #build = null

  set languages({ available, current }) {
    this.#available = available
    this.#current = current
    if (this.isConnected) this.#render()
  }

  connectedCallback() {
    if (this.#available.length) this.#render()
  }

  reveal() {
    const build = this.#build
    this.#build = null
    build?.()
  }

  #render() {
    if (this.#available.length < 2) {
      this.replaceChildren()
      return
    }
    const body = this.#available.length <= JOIN_MAX ? this.#segments() : this.#list()
    this.replaceChildren(
      el('div', 'flex flex-col gap-1', menuSectionHeading(GLOBE_SVG, t('lang.label')), body),
    )
  }

  #segments() {
    const row = el('div', 'join w-full')
    const segment = (key, label, title) => {
      const active = key === this.#current
      const btn = el('button', 'btn btn-xs join-item grow', text(label))
      btn.type = 'button'
      btn.dataset.langChoice = key
      btn.title = title
      btn.classList.toggle('btn-active', active)
      btn.setAttribute('aria-pressed', String(active))
      btn.addEventListener('click', () => this.#pick(key))
      row.append(btn)
    }
    segment(BROWSER, t('lang.browser'), `${t('lang.browser')} — ${currentLanguage().toUpperCase()}`)
    for (const code of this.#available) segment(code, code.toUpperCase(), code)
    return row
  }

  #pick(key) {
    if (key === this.#current) return
    writePref(LANG_KEY, key)
    window.location.reload()
  }

  #list() {
    const menu = el('ul', 'menu w-full flex-nowrap max-h-56 overflow-y-auto p-0')
    const entry = (key, tag, label) => {
      const active = key === this.#current
      const check = icon(CHECK_MARK_SVG_SM, active ? 'shrink-0' : 'shrink-0 invisible')
      const btn = el(
        'button',
        active ? 'menu-active flex items-center gap-2 text-sm' : 'flex items-center gap-2 text-sm',
        el('span', 'font-mono text-xs text-subtle uppercase', text(tag)),
        el('span', 'grow truncate', text(label)),
        check,
      )
      btn.type = 'button'
      btn.dataset.langChoice = key
      if (active) btn.setAttribute('aria-current', 'true')
      btn.addEventListener('click', () => this.#pick(key))
      menu.append(el('li', '', btn))
    }

    this.#build = () => {
      entry(BROWSER, currentLanguage(), t('lang.browser'))
      menu.append(el('li', 'pointer-events-none', el('div', 'divider my-0')))
      for (const code of this.#available) entry(code, code, languageName(code))
    }
    return menu
  }
}

if (!customElements.get('lang-switcher')) customElements.define('lang-switcher', LangSwitcher)
