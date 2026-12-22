import { t } from '../i18n/index.js'
import { el, externalLink, text } from './dom.js'

export function externalDocsLink(docs, className) {
  if (!docs?.url) return null
  // Invisible U+FE0E after the arrow: without it Android draws a colour emoji that ignores
  // `text-subtle`.
  const arrow = el('span', 'text-subtle ms-1', text('↗︎'))
  arrow.setAttribute('aria-hidden', 'true')
  const link = externalLink(
    className,
    docs.url,
    text(docs.description || t('doc.externalDocs')),
    arrow,
  )
  link.title = docs.url
  return link
}
