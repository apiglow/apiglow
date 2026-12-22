import { announcementKey } from '../announcements.js'
import { resolveI18n } from '../docs/pages.js'
import { currentLanguage, t } from '../i18n/index.js'
import { announce } from './a11y.js'
import { el, iconButton } from './dom.js'
import { CLOSE_SVG } from './icons.js'
import { markdownInline } from './markdown.js'

const LEVEL_CLASS = {
  info: 'alert alert-info',
  success: 'alert alert-success',
  warning: 'alert alert-warning',
  error: 'alert alert-error',
}

export function announcementBar(entries, { onDismiss = () => {} } = {}) {
  if (!entries.length) return null
  const bar = el('section', 'flex shrink-0 flex-col')
  bar.setAttribute('aria-label', t('announcement.region'))
  bar.dataset.announcements = ''
  for (const entry of entries) bar.append(announcementRow(entry, bar, onDismiss))
  return bar
}

function announcementRow(entry, bar, onDismiss) {
  const message = markdownInline(resolveI18n(entry.text, currentLanguage()))
  message.classList.add('grow')
  const row = el(
    'div',
    `${LEVEL_CLASS[entry.level]} api-announcement flex w-full items-center gap-3 rounded-none border-0 px-4 py-2 text-sm`,
    message,
  )
  row.dataset.announcement = entry.level
  if (!entry.dismissible) return row
  const close = iconButton(
    'btn btn-ghost btn-xs btn-circle shrink-0',
    CLOSE_SVG,
    t('announcement.dismiss'),
  )
  close.addEventListener('click', () => {
    row.remove()
    onDismiss(announcementKey(entry))
    if (!bar.firstElementChild) bar.remove()
    else bar.querySelector('button')?.focus()
    announce(t('announcement.dismissed'))
  })
  row.append(close)
  return row
}
