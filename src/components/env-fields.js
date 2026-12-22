import { t } from '../i18n/index.js'
import { el, text } from './dom.js'

// `basis-40` makes the row wrap on a phone: with `grow` alone the box shrinks to zero width at
// 390 px.
export function envValueBox(input, { sensitive = false } = {}) {
  input.type = sensitive ? 'password' : 'text'
  const box = el('label', 'input input-sm font-mono grow basis-40', input)
  if (!sensitive) return box
  const eye = el('button', 'btn btn-ghost btn-xs px-1', text('👁'))
  eye.type = 'button'
  eye.title = t('env.reveal')
  eye.setAttribute('aria-label', t('env.reveal'))
  eye.addEventListener('click', () => {
    input.type = input.type === 'password' ? 'text' : 'password'
  })
  box.append(eye)
  return box
}

export function removeRowButton(onRemove) {
  const btn = el('button', 'btn btn-ghost btn-xs', text('✕'))
  btn.type = 'button'
  btn.setAttribute('aria-label', t('env.removeRow'))
  btn.addEventListener('click', onRemove)
  return btn
}
