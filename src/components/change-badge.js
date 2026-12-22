import { t } from '../i18n/index.js'
import { el, text } from './dom.js'

const DOT_CLASS = {
  added: 'status status-success',
  changed: 'status status-warning',
}
const BADGE_CLASS = {
  added: 'badge badge-success badge-soft badge-xs',
  changed: 'badge badge-warning badge-soft badge-xs',
}

function changeLabel(status) {
  return status === 'added' ? t('changelog.mark.added') : t('changelog.mark.changed')
}

export function changeDot(status, title) {
  if (!DOT_CLASS[status]) return null
  const dot = el('span', `${DOT_CLASS[status]} shrink-0`)
  dot.setAttribute('role', 'img')
  dot.setAttribute('aria-label', title ?? changeLabel(status))
  dot.title = title ?? changeLabel(status)
  return dot
}

export function changeBadge(status) {
  if (!BADGE_CLASS[status]) return null
  return el('span', `${BADGE_CLASS[status]} shrink-0`, text(changeLabel(status)))
}
