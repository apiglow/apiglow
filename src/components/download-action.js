import { t } from '../i18n/index.js'
import { downloadText } from './download.js'
import { el, iconButton, text } from './dom.js'
import { DOWNLOAD_SVG, HELP_SVG } from './icons.js'

export function downloadAction({ help, helpText, label, filename, load, onError, notes = [] }) {
  const glyph = el('span')
  glyph.innerHTML = DOWNLOAD_SVG
  glyph.setAttribute('aria-hidden', 'true')
  const btnLabel = el('span', '', text(label))
  const btn = el('button', 'btn btn-sm btn-primary btn-soft gap-1.5', glyph, btnLabel)
  btn.type = 'button'
  btn.addEventListener('click', async () => {
    btn.disabled = true
    glyph.className = 'loading loading-spinner loading-xs'
    glyph.replaceChildren()
    btnLabel.replaceChildren(text(t('app.loading')))
    try {
      downloadText(filename, await load())
    } catch (err) {
      console.error('[api-doc]', err)
      onError?.(err)
    } finally {
      btn.disabled = false
      glyph.className = ''
      glyph.innerHTML = DOWNLOAD_SVG
      btnLabel.replaceChildren(text(label))
    }
  })
  const explanation = el('p', 'text-sm text-subtle hidden', text(helpText))
  const helpBtn = iconButton('btn btn-ghost btn-xs btn-circle', HELP_SVG, help)
  helpBtn.setAttribute('aria-expanded', 'false')
  helpBtn.addEventListener('click', () => {
    const shown = explanation.classList.toggle('hidden')
    helpBtn.setAttribute('aria-expanded', String(!shown))
  })
  return {
    control: el('div', 'flex items-center gap-1', btn, helpBtn),
    explanation,
    notes: notes.map((line) => el('p', 'text-xs text-subtle', text(line))),
  }
}

export function downloadsBar(actions) {
  if (!actions.length) return null
  return el(
    'div',
    'flex flex-col gap-2 mt-4',
    el('div', 'flex flex-wrap items-center gap-x-4 gap-y-2', ...actions.map((a) => a.control)),
    ...actions.flatMap((a) => a.notes),
    ...actions.map((a) => a.explanation),
  )
}
