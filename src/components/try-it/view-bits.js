import { currentLanguage, t } from '../../i18n/index.js'
import { scrollBlock } from '../a11y.js'
import { confirmed, writeClipboard } from '../copy-button.js'
import { el, text } from '../dom.js'
import { CHECK_SVG_SM, COPY_SVG_SM } from '../icons.js'
import { highlightSource } from '../markdown.js'

export function labeledBlock(title, content) {
  return el('div', '', el('div', 'text-label uppercase text-subtle mb-1', text(title)), content)
}

export function copyIconButton(getText) {
  const btn = el(
    'button',
    'btn btn-ghost btn-xs px-1.5 text-white/60 hover:text-white hover:bg-white/10 border-0 shrink-0',
  )
  btn.type = 'button'
  btn.innerHTML = COPY_SVG_SM
  btn.title = t('export.copy')
  btn.setAttribute('aria-label', t('export.copy'))
  const confirm = confirmed((done) => {
    btn.innerHTML = done ? CHECK_SVG_SM : COPY_SVG_SM
    btn.classList.toggle('text-white/60', !done)
    btn.classList.toggle('text-emerald-300', done)
  })
  btn.addEventListener('click', async () => {
    if (await writeClipboard(getText())) confirm()
  })
  return btn
}

export function runTime(timestamp) {
  const elapsed = Date.now() - timestamp
  if (elapsed < 60_000) return t('tryit.runJustNow')
  if (elapsed < 3_600_000) {
    return new Intl.RelativeTimeFormat(currentLanguage(), { numeric: 'auto' }).format(
      -Math.round(elapsed / 60_000),
      'minute',
    )
  }
  return new Date(timestamp).toLocaleTimeString()
}

export const PANEL_BUTTON =
  'btn btn-ghost btn-xs text-white/70 hover:text-white hover:bg-white/10 border-0'

export function panelToggleButton(label, onClick) {
  const btn = el('button', PANEL_BUTTON, text(label))
  btn.type = 'button'
  btn.addEventListener('click', onClick)
  return btn
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function proxyToggle(onToggle) {
  const toggle = el('input', 'toggle toggle-sm')
  toggle.type = 'checkbox'
  toggle.addEventListener('change', () => onToggle(toggle.checked))
  return el(
    'label',
    'flex items-center gap-2 cursor-pointer',
    toggle,
    el('span', '', text(t('tryit.proxy'))),
  )
}

export function alertBox(colorClass, message) {
  const box = el('div', `alert ${colorClass} text-xs py-2`, el('span', '', text(message)))
  box.setAttribute('role', 'alert')
  return box
}

export const STATUS_PILL = {
  1: 'bg-sky-400/15 text-sky-300',
  2: 'bg-emerald-400/15 text-emerald-300',
  3: 'bg-sky-400/15 text-sky-300',
  4: 'bg-amber-400/15 text-amber-300',
  5: 'bg-red-400/15 text-red-300',
  default: 'bg-white/10 text-white/70',
  muted: 'bg-white/5 text-white/75',
}

export const STATUS_DOT = {
  1: 'bg-sky-400',
  2: 'bg-emerald-400',
  3: 'bg-sky-400',
  4: 'bg-amber-400',
  5: 'bg-red-400',
  default: 'bg-white/40',
}

export function responseBody(content, isJson) {
  const code = el(
    'code',
    isJson ? 'hljs language-json text-xs whitespace-pre' : 'text-xs whitespace-pre',
  )
  if (isJson) code.innerHTML = highlightSource(content ?? '', 'json')
  else code.textContent = content ?? ''
  return scrollBlock(
    el('pre', 'p-3 text-xs overflow-x-auto max-h-80 overflow-y-auto', code),
    t('a11y.scrollable.code'),
  )
}

export function headersView(headerEntries) {
  const count = el(
    'div',
    'text-[11px] font-mono text-white/60',
    text(t('tryit.headerCount', { n: headerEntries.length })),
  )
  const note = el('p', 'text-[11px] text-white/50 italic', text(t('tryit.exposeNote')))
  const rows = headerEntries.map(([name, value]) =>
    el(
      'div',
      'py-0.5 break-all font-mono',
      el('span', 'text-emerald-300', text(name)),
      el('span', 'text-white/80', text(`: ${value}`)),
    ),
  )
  return scrollBlock(
    el('div', 'p-3 text-xs flex flex-col gap-1 max-h-80 overflow-y-auto', count, ...rows, note),
    t('a11y.scrollable.headers'),
  )
}
