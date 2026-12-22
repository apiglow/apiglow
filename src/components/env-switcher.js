import { t } from '../i18n/index.js'
import { el, icon, text } from './dom.js'
import { detailsDropdown } from './dropdown.js'
import { CHECK_MARK_SVG, CHEVRON_SVG_SM, LAYERS_SVG } from './icons.js'
import { ENV_AURA, ENV_GRADIENT, ENV_SWATCH } from '../env/colors.js'
import { envLabel } from '../env/store.js'

function colorDot(color, extra = 'size-2.5') {
  return el('span', `${extra} shrink-0 rounded-full ${ENV_SWATCH[color] ?? 'bg-base-content/25'}`)
}

class EnvSwitcher extends HTMLElement {
  #store = null
  #authVariables = []
  #variables = null
  #close = () => {}
  onManage = null

  set store(store) {
    this.#store = store
    if (this.isConnected) this.#render()
  }

  set variables(variables) {
    this.#variables = variables
    variables.addEventListener('change', () => {
      if (this.isConnected) this.#render()
    })
    if (this.isConnected) this.#render()
  }

  set authVariables(names) {
    this.#authVariables = names ?? []
    if (this.isConnected) this.#render()
  }

  connectedCallback() {
    this.classList.add('block')
    this.#render()
  }

  #missingAuth(env) {
    if (!this.#authVariables.length) return false
    return !this.#authVariables.some((name) => this.#variables.sourceOf(name, env) !== null)
  }

  #render() {
    if (!this.#store) return
    const envs = this.#store.list()
    const selected = this.#store.selected()

    const labelText = selected ? envLabel(selected) : t('env.none')
    const label = el('span', 'max-sm:hidden truncate max-w-28 font-normal', text(labelText))
    label.dataset.envName = ''
    const chevron = icon(CHEVRON_SVG_SM, 'shrink-0')
    const summary = el(
      'summary',
      `btn btn-sm gap-2 ${ENV_GRADIENT[selected?.color] ?? ''}`,
      colorDot(selected?.color),
      label,
      selected?.baseUrl
        ? el(
            'span',
            'hidden lg:inline font-mono text-xs text-faint truncate max-w-40',
            text(selected.baseUrl),
          )
        : null,
      chevron,
    )
    summary.setAttribute('aria-label', `${t('env.select')} — ${labelText}`)
    summary.title =
      selected?.baseUrl && selected.baseUrl !== labelText
        ? `${labelText} — ${selected.baseUrl}`
        : labelText

    const menu = el(
      'ul',
      'dropdown-content menu bg-base-100 rounded-box border border-base-300 shadow-sm z-50 w-72 p-1',
    )
    if (!envs.length) {
      menu.append(
        el('li', 'w-full menu-disabled', el('span', 'text-sm text-subtle', text(t('env.none')))),
      )
    }
    for (const env of envs) {
      menu.append(this.#envItem(env, env.id === this.#store.selectedId))
    }
    if (this.onManage) {
      const layers = icon(LAYERS_SVG, 'text-subtle')
      const manage = el(
        'button',
        'w-full min-w-0 flex items-center gap-2 text-sm',
        layers,
        text(t('env.manage')),
      )
      manage.type = 'button'
      manage.addEventListener('click', () => {
        this.#close()
        this.onManage?.()
      })
      menu.append(
        el('li', `w-full ${envs.length ? 'border-t border-base-300 mt-1 pt-1' : ''}`, manage),
      )
    }

    const dropdown = detailsDropdown('dropdown-start md:dropdown-end', summary, menu)
    this.#close = dropdown.close
    // The aura's stacking context traps the list's z-50: z-20 lifts it above the page, under the
    // mobile overlay (z-30).
    this.replaceChildren(
      el('div', `relative z-20 ${ENV_AURA[selected?.color] ?? ''}`, dropdown.details),
    )
  }

  #baseUrlLabel(baseUrl) {
    const span = el('span', 'font-mono text-xs text-subtle truncate', text(baseUrl))
    span.title = baseUrl
    return span
  }

  #envItem(env, isSelected) {
    // daisyUI menus are `column wrap`: without `w-full`, here and on the `<li>`, a long base URL
    // overflows the menu.
    const item = el('button', 'w-full min-w-0 flex items-start gap-2 py-2')
    item.type = 'button'
    item.dataset.envOption = env.id
    if (isSelected) item.classList.add('menu-active')
    item.setAttribute('aria-current', String(isSelected))
    item.addEventListener('click', () => {
      this.#close()
      this.#store.select(env.id)
    })

    const name = envLabel(env)
    const nameLabel = el('span', 'truncate font-medium', text(name))
    nameLabel.title = name
    const title = el(
      'div',
      'flex items-center gap-2 min-w-0',
      nameLabel,
      this.#missingAuth(env)
        ? el('span', 'badge badge-warning badge-xs shrink-0', text(t('env.noCredentials')))
        : null,
    )
    const check = icon(isSelected ? CHECK_MARK_SVG : '', 'shrink-0 text-success')
    item.append(
      colorDot(env.color, 'size-2.5 mt-1.5'),
      el(
        'div',
        'grow min-w-0 flex flex-col gap-0.5',
        title,
        env.baseUrl === name
          ? null
          : env.baseUrl
            ? this.#baseUrlLabel(env.baseUrl)
            : el('span', 'text-xs text-faint italic', text(t('env.noBaseUrl'))),
      ),
      check,
    )
    return el('li', 'w-full', item)
  }
}

if (!customElements.get('env-switcher')) customElements.define('env-switcher', EnvSwitcher)
