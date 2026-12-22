import { t } from '../i18n/index.js'
import { el, text } from './dom.js'

function pagerLink(page, directionKey, isNext) {
  const arrow = el('span', 'text-subtle shrink-0', text(isNext ? '→' : '←'))
  const name = el('span', 'truncate', text(page.label))
  const link = el(
    'a',
    'btn btn-soft min-w-0 max-w-[48%]',
    ...(isNext ? [name, arrow] : [arrow, name]),
  )
  link.href = page.href
  if (page.title) link.title = page.title
  for (const [key, value] of Object.entries(page.dataset ?? {})) link.dataset[key] = value
  link.setAttribute('aria-label', `${t(directionKey)} — ${page.label}`)
  return link
}

export function pagerSection({ prev, next }, labels) {
  if (!prev && !next) return null
  const nav = el(
    'nav',
    'mt-10 pt-6 border-t border-base-300/70 flex items-center justify-between gap-3',
    prev ? pagerLink(prev, labels.prev, false) : el('span'),
    next ? pagerLink(next, labels.next, true) : el('span'),
  )
  nav.setAttribute('aria-label', t(labels.section))
  return nav
}
