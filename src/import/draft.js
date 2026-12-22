import { isForbiddenRequestHeader } from '../openapi/forbidden.js'

export function makeDraft(overrides = {}) {
  return {
    name: null,
    method: 'GET',
    url: '',
    headers: [],
    body: null,
    fields: null,
    bodyMode: null,
    auth: null,
    warnings: [],
    ...overrides,
  }
}

// `Cookie` is let through: `match.js` drops it with a warning.
const RECORDING_HEADERS = new Set(['user-agent', 'permissions-policy'])

export function isTransportHeader(name) {
  const lower = String(name ?? '').toLowerCase()
  if (lower === 'cookie') return false
  return lower.startsWith(':') || RECORDING_HEADERS.has(lower) || isForbiddenRequestHeader(lower)
}
