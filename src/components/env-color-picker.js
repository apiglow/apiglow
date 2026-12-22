import { t } from '../i18n/index.js'
import { ENV_COLORS, ENV_SWATCH } from '../env/colors.js'
import { el, text } from './dom.js'

export function envColorPicker(selected, onPick) {
  const swatch = (color, classes, label) => {
    const btn = el('button', 'size-6 shrink-0 grid place-items-center cursor-pointer rounded-full')
    const dot = el('span', `size-4 shrink-0 rounded-full ${classes}`)
    btn.type = 'button'
    btn.title = label
    btn.setAttribute('aria-label', label)
    btn.setAttribute('aria-pressed', String(selected === color))
    if (selected === color)
      dot.classList.add('ring-2', 'ring-base-content', 'ring-offset-2', 'ring-offset-base-100')
    btn.append(dot)
    btn.addEventListener('click', () => onPick(color))
    return btn
  }
  return el(
    'div',
    'flex flex-wrap items-center gap-1.5',
    el('span', 'text-xs text-subtle me-1', text(t('env.color'))),
    swatch(null, 'border border-base-300', t('env.colorNone')),
    ...ENV_COLORS.map((color) => swatch(color, ENV_SWATCH[color], t(`env.color.${color}`))),
  )
}
