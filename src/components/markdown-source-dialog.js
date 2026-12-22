import { t } from '../i18n/index.js'
import { modalDismiss, openModal, scrollBlock } from './a11y.js'
import { copyableBlock } from './copy-button.js'
import { el, text } from './dom.js'
import { downloadText } from './download.js'

export function openMarkdownSource(markdown, { title, filename }) {
  const { backdrop, dismiss } = modalDismiss({
    backdropLabel: t('doc.viewMarkdownClose'),
    closeLabel: t('doc.viewMarkdownClose'),
  })
  const download = el('button', 'btn btn-sm', text(t('doc.viewMarkdownDownload')))
  download.type = 'button'
  download.addEventListener('click', () => downloadText(filename, markdown))
  const source = scrollBlock(
    el(
      'pre',
      'max-h-[60vh] overflow-auto rounded-box border border-base-300 bg-base-200/50 p-3 text-xs whitespace-pre-wrap break-words',
      el('code', '', text(markdown)),
    ),
    t('a11y.scrollable.code'),
  )
  const dialog = el(
    'dialog',
    'modal',
    el(
      'div',
      'modal-box max-w-3xl flex flex-col gap-3',
      dismiss,
      el(
        'header',
        'flex flex-wrap items-baseline gap-x-3 gap-y-1 pe-8',
        el('h3', 'text-lg font-semibold', text(t('doc.viewMarkdown'))),
        el('span', 'text-sm text-subtle', text(title)),
      ),
      copyableBlock(source, () => markdown, t('doc.copyPageMarkdown')),
      el('div', 'modal-action mt-0', download),
    ),
    backdrop,
  )
  dialog.dataset.markdownSource = ''
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  document.body.append(dialog)
  openModal(dialog)
  return dialog
}
