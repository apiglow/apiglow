import { t } from '../i18n/index.js'
import { announce } from './a11y.js'
import { el, text } from './dom.js'
import { CHECK_SVG_SM_BOLD, COPY_SVG_SM } from './icons.js'

const CONFIRM_MS = 1500

export async function writeClipboard(value) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch (err) {
    console.error('[api-doc] clipboard write failed:', err)
    return false
  }
}

// Safari refuses a clipboard write once the click gesture has expired: `ClipboardItem` takes the
// pending text, so nothing is awaited first.
export async function writeClipboardLater(load) {
  try {
    if (typeof ClipboardItem === 'function' && navigator.clipboard.write) {
      const blob = load().then((value) => new Blob([value], { type: 'text/plain' }))
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
    } else {
      await navigator.clipboard.writeText(await load())
    }
    return true
  } catch (err) {
    console.error('[api-doc] clipboard write failed:', err)
    return false
  }
}

export function confirmed(apply) {
  let restore = null
  return () => {
    apply(true)
    clearTimeout(restore)
    restore = setTimeout(() => apply(false), CONFIRM_MS)
  }
}

export function hoverCopyButton(getText, label = t('doc.copyUrl')) {
  const btn = el('button', 'btn btn-ghost btn-xs px-1 shrink-0 api-hover-reveal')
  btn.type = 'button'
  btn.innerHTML = COPY_SVG_SM
  btn.title = label
  btn.setAttribute('aria-label', label)
  const confirm = confirmed((done) => {
    btn.innerHTML = done ? CHECK_SVG_SM_BOLD : COPY_SVG_SM
    btn.classList.toggle('text-success', done)
  })
  btn.addEventListener('click', async () => {
    if (await writeClipboard(getText())) confirm()
  })
  return btn
}

export function copyTextButton({
  classes,
  label,
  getText,
  copiedLabel = t('export.copied'),
  announceText = null,
  successClass = null,
}) {
  const idle = typeof label === 'function' ? label : () => [text(label)]
  const btn = el('button', classes, ...idle())
  btn.type = 'button'
  const confirm = confirmed((done) => {
    btn.replaceChildren(...(done ? [text(copiedLabel)] : idle()))
    if (successClass) btn.classList.toggle(successClass, done)
  })
  btn.addEventListener('click', async () => {
    if (!(await writeClipboard(await getText()))) return
    confirm()
    announce(announceText)
  })
  return btn
}

export function copyableBlock(block, getText, label) {
  return el(
    'div',
    'group relative',
    block,
    el('div', 'absolute top-2 end-2', hoverCopyButton(getText, label)),
  )
}
