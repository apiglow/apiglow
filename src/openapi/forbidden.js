// The lists are the Fetch standard's, not one engine's: `User-Agent` is absent although Chromium
// still drops it.

const FORBIDDEN_METHODS = new Set(['connect', 'trace', 'track'])

const FORBIDDEN_HEADER_NAMES = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via',
])

const METHOD_OVERRIDE_HEADERS = new Set([
  'x-http-method',
  'x-http-method-override',
  'x-method-override',
])

export function isForbiddenMethod(method) {
  return FORBIDDEN_METHODS.has(String(method ?? '').toLowerCase())
}

export function isForbiddenRequestHeader(name, value) {
  const lower = String(name ?? '').toLowerCase()
  if (FORBIDDEN_HEADER_NAMES.has(lower)) return true
  if (lower.startsWith('proxy-') || lower.startsWith('sec-')) return true
  if (!METHOD_OVERRIDE_HEADERS.has(lower) || value === undefined || value === null) return false
  return String(value)
    .split(',')
    .some((method) => isForbiddenMethod(method.trim()))
}
