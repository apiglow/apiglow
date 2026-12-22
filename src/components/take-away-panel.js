import { t } from '../i18n/index.js'
import { scrollBlock } from './a11y.js'
import { copyableBlock } from './copy-button.js'
import { el, icon, text } from './dom.js'
import { downloadText } from './download.js'
import { DOWNLOAD_SVG } from './icons.js'

export function takeAwayPanel({ title, intro, state = {}, onState = () => {} }, ...body) {
  const panel = el(
    'details',
    'collapse collapse-arrow card-border border border-base-300 bg-base-200/50',
    el(
      'summary',
      'collapse-title p-4 pe-10 min-h-0',
      el(
        'div',
        'flex flex-wrap items-baseline gap-x-3 gap-y-1',
        el('h2', 'card-title text-base', text(title)),
        el('span', 'text-sm text-subtle', text(intro)),
      ),
    ),
    el('div', 'collapse-content p-4 pt-0 flex flex-col gap-3', ...body.filter(Boolean)),
  )
  panel.open = state.open === true
  panel.addEventListener('toggle', () => onState({ open: panel.open }))
  return panel
}

export function takeAwaySource(getText, label, codeClass) {
  const code = el('code', codeClass)
  const pre = scrollBlock(
    el('pre', 'bg-base-300/40 rounded-box p-3 text-xs overflow-x-auto', code),
    t('a11y.scrollable.code'),
  )
  return { node: copyableBlock(pre, getText, label), code }
}

export function takeAwayDownload(label, getFile) {
  const btn = el('button', 'btn btn-sm btn-primary btn-soft gap-1.5')
  btn.type = 'button'
  btn.append(icon(DOWNLOAD_SVG, 'shrink-0'), el('span', '', text(label)))
  btn.addEventListener('click', () => {
    const { filename, content } = getFile()
    downloadText(filename, content)
  })
  return btn
}

export function warningList() {
  return el('ul', 'flex flex-col gap-1 text-xs text-subtle')
}

export function setWarnings(list, messages) {
  // Invisible U+FE0E after the sign: without it Android draws a colour emoji that ignores
  // `text-subtle`.
  list.replaceChildren(...messages.map((message) => el('li', '', text(`⚠︎ ${message}`))))
}
