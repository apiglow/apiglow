import { t } from '../i18n/index.js'
import { el, icon, text } from './dom.js'
import { detailsDropdown } from './dropdown.js'
import { DOTS_SVG, GEAR_SVG, HELP_SVG } from './icons.js'

export function menuSectionHeading(svg, label) {
  return el(
    'p',
    'flex items-center gap-2 px-2 pt-1 text-xs font-medium text-subtle',
    icon(svg, 'shrink-0'),
    text(label),
  )
}

export function appMenu({ themeSwitcher, langSwitcher, onSettings, onAbout }) {
  const trigger = el('summary', 'btn btn-sm btn-ghost btn-square', icon(DOTS_SVG, 'text-subtle'))
  trigger.title = t('menu.label')
  trigger.setAttribute('aria-label', t('menu.label'))
  trigger.dataset.appMenu = ''

  let close = () => {}
  const item = (svg, label, marker, onClick) => {
    const btn = el(
      'button',
      'flex w-full items-center gap-2 text-sm',
      icon(svg, 'shrink-0 text-subtle'),
      el('span', 'grow text-start', text(label)),
    )
    btn.type = 'button'
    btn.dataset[marker] = ''
    btn.addEventListener('click', () => {
      // Before the menu closes: the modal returns focus to the element that had it, and a closed
      // `<details>` does not render its items.
      trigger.focus()
      close()
      onClick()
    })
    return el('li', 'w-full', btn)
  }

  const actions = el(
    'ul',
    'menu w-full p-0',
    item(GEAR_SVG, t('settings.open'), 'menuSettings', onSettings),
    item(HELP_SVG, t('about.open'), 'menuAbout', onAbout),
  )

  const sections = [themeSwitcher, langSwitcher].filter(Boolean)
  const content = el(
    'div',
    'dropdown-content z-30 flex w-60 flex-col rounded-box border border-base-300 bg-base-100 p-1 shadow-sm',
    ...sections.flatMap((section) => [section, el('div', 'my-1 border-t border-base-300')]),
    actions,
  )

  const dropdown = detailsDropdown('dropdown-end', trigger, content)
  close = dropdown.close
  dropdown.details.addEventListener('toggle', () => {
    if (dropdown.details.open) for (const section of sections) section.reveal?.()
  })
  return dropdown.details
}
