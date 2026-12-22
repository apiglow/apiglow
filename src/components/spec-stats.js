import { currentLanguage, t } from '../i18n/index.js'
import { el, text } from './dom.js'

export function specStats(entries) {
  const stats = entries.filter(([, value]) => value != null)
  if (!stats.length) return null
  return el(
    'div',
    'stats stats-vertical sm:stats-horizontal w-full sm:w-auto shadow-sm border border-base-300',
    ...stats.map(([key, value]) =>
      el(
        'div',
        'stat py-3',
        el('div', 'stat-title text-xs', text(t(`welcome.${key}`))),
        el(
          'div',
          'stat-value text-2xl tabular-nums',
          text(new Intl.NumberFormat(currentLanguage()).format(value)),
        ),
      ),
    ),
  )
}
