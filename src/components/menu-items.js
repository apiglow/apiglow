import { t } from '../i18n/index.js'
import { el, icon, text } from './dom.js'
import { EXTERNAL_SVG } from './icons.js'

export function menuItem(labelKey, svg, onClick) {
  const label = el('span', '', text(t(labelKey)))
  const btn = el('button', 'flex items-center gap-2 text-sm', icon(svg, 'text-subtle'), label)
  btn.type = 'button'
  btn.addEventListener('click', () => onClick({ btn, label }))
  return el('li', '', btn)
}

// No `target`: these links open a custom scheme, and a blank tab would stay behind.
export function menuLinkItem(labelKey, href, close) {
  const anchor = el(
    'a',
    'flex items-center gap-2 text-sm',
    icon(EXTERNAL_SVG, 'text-subtle'),
    el('span', '', text(t(labelKey))),
  )
  anchor.href = href
  anchor.addEventListener('click', () => close())
  return el('li', '', anchor)
}

export function menuTitle(labelKey) {
  return el('li', 'menu-title text-label uppercase', text(t(labelKey)))
}

export function confirmCopy(label, labelKey, close) {
  label.replaceChildren(text(t('export.copied')))
  setTimeout(() => {
    label.replaceChildren(text(t(labelKey)))
    close()
  }, 900)
}
