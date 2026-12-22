import { MASK } from '../export/redact.js'
import { t } from '../i18n/index.js'
import { el, text } from './dom.js'
import { pointerToPath } from '../scenarios/pointer.js'
import { statusColorClass } from './method-colors.js'

const STATUS_BADGE = {
  ok: 'badge badge-success badge-sm',
  failed: 'badge badge-error badge-sm',
  blocked: 'badge badge-warning badge-sm',
  skipped: 'badge badge-ghost badge-sm',
}

export function stepReportBlock(result, { openHistory = null, showMissing = true } = {}) {
  const status = result.result?.response?.status
  const head = el(
    'div',
    'flex flex-wrap items-center gap-2 text-sm',
    el(
      'span',
      STATUS_BADGE[result.status] ?? 'badge badge-sm',
      text(t(`scenario.status.${result.status}`)),
    ),
    result.reason ? el('span', 'text-subtle', text(t(`scenario.reason.${result.reason}`))) : null,
    status
      ? el('span', `font-mono font-bold ${statusColorClass(status)}`, text(String(status)))
      : null,
    result.result
      ? el('span', 'text-subtle font-mono text-xs', text(`${result.result.durationMs} ms`))
      : null,
  )
  if (result.result && openHistory) {
    const link = el('button', 'btn btn-ghost btn-xs', text(t('scenario.viewInHistory')))
    link.type = 'button'
    link.addEventListener('click', () => openHistory({ opId: result.opId, stepId: result.stepId }))
    head.append(link)
  }
  const lines = []
  for (const name of showMissing ? (result.missing ?? []) : []) {
    lines.push(
      el('div', 'font-mono text-xs text-error', text(t('tryit.missingVars', { names: name }))),
    )
  }
  if (result.result?.error) {
    lines.push(el('code', 'font-mono text-xs break-all text-error', text(result.result.error)))
  }
  for (const check of result.checks ?? []) {
    if (check.ok) continue
    lines.push(el('div', 'font-mono text-xs text-error break-all', text(checkLabel(check))))
  }
  for (const extract of result.extracted ?? []) {
    const value = extract.ok
      ? `${extract.name} = ${extract.sensitive ? MASK : extract.value}`
      : `${extract.name} — ${t(`scenario.extract.${extract.code}`)}`
    lines.push(
      el(
        'div',
        `font-mono text-xs break-all ${extract.ok ? 'text-subtle' : 'text-error'}`,
        text(value),
      ),
    )
  }
  for (const warning of result.warnings ?? []) {
    lines.push(
      el(
        'div',
        'font-mono text-xs text-subtle',
        text(t('scenario.warn.variable-shadowed', { name: warning.name })),
      ),
    )
  }
  return el('div', 'border-t border-base-300 pt-2 flex flex-col gap-1', head, ...lines)
}

function checkLabel(check) {
  if (check.kind === 'status') {
    return t('scenario.checkStatus', { expected: check.expected, actual: check.actual })
  }
  if (check.op === 'matches') {
    return t('scenario.checkMatches', {
      query: check.query,
      reason: t(`scenario.match.${check.code ?? 'empty'}`),
    })
  }
  const pointer = pointerToPath(check.pointer) || t('scenario.chain.wholeBody')
  if (check.op === 'regex' && !check.code) {
    return t('scenario.checkRegex', {
      pointer,
      pattern: check.expected,
      actual: formatValue(check.actual),
    })
  }
  return t('scenario.checkAssertion', {
    pointer,
    expected: check.code ? t(`scenario.extract.${check.code}`) : formatValue(check.expected),
    actual: formatValue(check.actual),
  })
}

function formatValue(value) {
  if (value === undefined) return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
