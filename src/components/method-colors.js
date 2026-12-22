export const METHOD_BADGE = {
  get: 'badge badge-soft badge-info',
  post: 'badge badge-soft badge-success',
  put: 'badge badge-soft badge-warning',
  patch: 'badge badge-soft badge-warning',
  delete: 'badge badge-soft badge-error',
  query: 'badge badge-soft badge-secondary',
  options: 'badge badge-ghost',
  head: 'badge badge-ghost',
  trace: 'badge badge-ghost',
}

export function methodBadgeClass(method, size = 'badge-xs') {
  return `${METHOD_BADGE[method] ?? 'badge badge-ghost'} ${size} font-mono uppercase shrink-0`
}

const STATUS_TEXT = {
  1: 'text-info',
  2: 'text-success',
  3: 'text-info',
  4: 'text-warning',
  5: 'text-error',
  default: 'text-subtle',
}

export function statusColorClass(status) {
  return STATUS_TEXT[String(status)[0]] ?? STATUS_TEXT.default
}

const METHOD_TINT = {
  get: { border: 'border-info/30', bar: 'bg-info/8' },
  post: { border: 'border-success/30', bar: 'bg-success/8' },
  put: { border: 'border-warning/30', bar: 'bg-warning/8' },
  patch: { border: 'border-warning/30', bar: 'bg-warning/8' },
  delete: { border: 'border-error/30', bar: 'bg-error/8' },
  query: { border: 'border-secondary/30', bar: 'bg-secondary/8' },
}

export function methodTint(method) {
  return METHOD_TINT[method] ?? { border: 'border-base-300', bar: 'bg-base-200/60' }
}
