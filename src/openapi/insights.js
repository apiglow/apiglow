import { isBlockedAsMixedContent } from './mixed-content.js'

// Array order is the order of the chips on screen.
const HEADER_FAMILIES = [
  { kind: 'rate-limit', parse: parseRateLimit },
  { kind: 'retry-after', parse: parseRetryAfter },
  { kind: 'deprecation', parse: parseDeprecation },
  { kind: 'pagination', parse: parsePagination },
  { kind: 'correlation', parse: parseCorrelation },
  { kind: 'validators', parse: parseValidators },
]

const REPLAYABLE_METHODS = ['GET', 'HEAD']

const RATE_LIMIT_LIMIT = ['ratelimit-limit', 'x-ratelimit-limit']
const RATE_LIMIT_REMAINING = ['ratelimit-remaining', 'x-ratelimit-remaining']
const RATE_LIMIT_RESET = ['ratelimit-reset', 'x-ratelimit-reset']

const RATE_LIMIT_LOW_RATIO = 0.1

const RETRY_AFTER_STATUSES = [429, 503]

// Most specific first: the first header found wins.
const CORRELATION_HEADERS = [
  'traceparent',
  'x-request-id',
  'x-correlation-id',
  'x-amzn-requestid',
  'cf-ray',
]

const PAGINATION_RELS = ['next', 'prev', 'first', 'last']
const REL_ALIASES = { previous: 'prev' }

/**
 * @param {Array<[string,string]>} headers - stored response headers, as `send()` records them.
 * @param {object} context
 * @param {number} context.status - HTTP status, gates `Retry-After`.
 * @param {string} context.method - request method, gates the §4.2 actions.
 * @param {string} context.url - request URL, the base `Link` targets resolve against.
 * @param {number} context.now - instant the deltas are relative to; pass the entry's
 *   timestamp to read an archived response as of when it arrived.
 * @returns {Array<{kind: string}>}
 */
export function analyzeResponseHeaders(
  headers,
  { status = 0, method = 'GET', url = '', now } = {},
) {
  const context = {
    get: headerReader(headers),
    status: Number(status) || 0,
    method: String(method ?? '').toUpperCase(),
    url: String(url ?? ''),
    now: Number.isFinite(now) ? now : Date.now(),
  }
  const insights = []
  for (const { kind, parse } of HEADER_FAMILIES) {
    const parsed = parse(context)
    if (parsed) insights.push({ kind, ...parsed })
  }
  return insights
}

function headerReader(headers) {
  const byName = new Map()
  for (const pair of Array.isArray(headers) ? headers : []) {
    const [name, value] = Array.isArray(pair) ? pair : []
    if (typeof name !== 'string' || value == null) continue
    const key = name.trim().toLowerCase()
    const text = String(value)
    byName.set(key, byName.has(key) ? `${byName.get(key)}, ${text}` : text)
  }
  return (...names) => {
    for (const name of names) {
      const value = byName.get(name)?.trim()
      if (value) return value
    }
    return null
  }
}

function parseRateLimit({ get, now }) {
  const limit = integer(get(...RATE_LIMIT_LIMIT))
  const remaining = integer(get(...RATE_LIMIT_REMAINING))
  const resetSeconds = countdown(get(...RATE_LIMIT_RESET), now)
  if (limit === null && remaining === null && resetSeconds === null) return null
  return { limit, remaining, resetSeconds, low: isQuotaLow(limit, remaining) }
}

function isQuotaLow(limit, remaining) {
  if (remaining === null) return false
  if (limit === null || limit === 0) return remaining === 0
  return remaining / limit <= RATE_LIMIT_LOW_RATIO
}

function parseRetryAfter({ get, status, now }) {
  if (!RETRY_AFTER_STATUSES.includes(status)) return null
  const seconds = delaySeconds(get('retry-after'), now)
  return seconds === null ? null : { seconds }
}

function parseDeprecation({ get }) {
  const { deprecated, deprecatedDate } = parseDeprecationHeader(get('deprecation'))
  const sunsetDate = httpDate(get('sunset'))
  if (!deprecated && sunsetDate === null) return null
  return { deprecated, deprecatedDate, sunsetDate }
}

// Three forms are in use: the RFC 9745 date (`@1735689600`), and the boolean and HTTP-date of
// earlier drafts.
function parseDeprecationHeader(raw) {
  const none = { deprecated: false, deprecatedDate: null }
  if (!raw) return none
  const value = raw.trim()
  if (/^true$/i.test(value)) return { deprecated: true, deprecatedDate: null }
  if (/^false$/i.test(value)) return none
  const stamp = /^@(-?\d+)$/.exec(value)
  if (stamp) return { deprecated: true, deprecatedDate: Number(stamp[1]) * 1000 }
  const date = httpDate(value)
  return date === null ? none : { deprecated: true, deprecatedDate: date }
}

function parsePagination({ get, url, method }) {
  const links = parseLinkHeader(get('link'), url)
  if (!links.length) return null
  return { links, followable: REPLAYABLE_METHODS.includes(method) }
}

// Delimited by the angle brackets, not split on commas: a cursor URL may contain one.
const LINK_VALUE = /<([^>]*)>([^<]*)/g
const LINK_REL = /;\s*rel\s*=\s*(?:"([^"]*)"|([^";,\s]+))/i

function parseLinkHeader(raw, base) {
  if (!raw) return []
  const found = new Map()
  for (const [, target, params] of raw.matchAll(LINK_VALUE)) {
    const rels = LINK_REL.exec(params)
    if (!rels) continue
    const resolved = absoluteHttpUrl(target, base)
    if (!resolved) continue
    for (const token of (rels[1] ?? rels[2]).trim().toLowerCase().split(/\s+/)) {
      const rel = REL_ALIASES[token] ?? token
      if (PAGINATION_RELS.includes(rel) && !found.has(rel)) found.set(rel, resolved)
    }
  }
  return PAGINATION_RELS.filter((rel) => found.has(rel)).map((rel) => ({
    rel,
    url: found.get(rel),
  }))
}

function absoluteHttpUrl(target, base) {
  try {
    const url = new URL(target.trim(), base || undefined)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

function parseCorrelation({ get }) {
  for (const name of CORRELATION_HEADERS) {
    const value = get(name)
    if (value) return { name, value }
  }
  return null
}

function parseValidators({ get, method }) {
  const etag = get('etag')
  const raw = get('last-modified')
  const lastModified = httpDate(raw) === null ? null : raw
  if (!etag && !lastModified) return null
  return { etag: etag ?? null, lastModified, replayable: REPLAYABLE_METHODS.includes(method) }
}

// Tolerates the quota-policy tail of the IETF drafts: `100, 100;w=60`.
const LEADING_INTEGER = /^\s*(\d+)\s*(?:[,;][\s\S]*)?$/

function integer(raw) {
  const match = raw === null ? null : LEADING_INTEGER.exec(raw)
  return match ? Number(match[1]) : null
}

// The IETF `RateLimit-Reset` is delta-seconds, but `X-RateLimit-Reset` is often a Unix timestamp:
// only the magnitude tells them apart.
const EPOCH_SECONDS_FLOOR = 1e9
const EPOCH_MILLIS_FLOOR = 1e12

function countdown(raw, now) {
  const value = integer(raw)
  if (value === null) return null
  if (value >= EPOCH_MILLIS_FLOOR) return fromNow(value, now)
  if (value >= EPOCH_SECONDS_FLOOR) return fromNow(value * 1000, now)
  return value
}

function delaySeconds(raw, now) {
  if (!raw) return null
  if (/^\d+$/.test(raw)) return Number(raw)
  return fromNow(httpDate(raw), now)
}

function httpDate(raw) {
  if (!raw) return null
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? null : parsed
}

function fromNow(instant, now) {
  return instant === null ? null : Math.max(0, Math.round((instant - now) / 1000))
}

/**
 * Reads a PerformanceResourceTiming entry into a storable snapshot.
 * @returns {{protocol: string, transferSize?: number, encodedBodySize?: number,
 *   decodedBodySize?: number, fromCache?: boolean}|null}
 */
export function extractTransfer(entry) {
  if (!entry) return null
  const protocol = typeof entry.nextHopProtocol === 'string' ? entry.nextHopProtocol.trim() : ''
  const transferSize = byteCount(entry.transferSize)
  const encodedBodySize = byteCount(entry.encodedBodySize)
  const decodedBodySize = byteCount(entry.decodedBodySize)
  // Cross-origin without `Timing-Allow-Origin`, every size reads 0: that means unknown, not
  // empty.
  if (encodedBodySize === 0 && transferSize === 0) return protocol ? { protocol } : null
  return {
    protocol,
    transferSize,
    encodedBodySize,
    decodedBodySize,
    fromCache: isFromCache(entry, transferSize, encodedBodySize),
  }
}

function isFromCache(entry, transferSize, encodedBodySize) {
  if ('deliveryType' in entry) return entry.deliveryType === 'cache'
  return transferSize === 0 && encodedBodySize > 0
}

function byteCount(value) {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0
}

const PROBE_TIMEOUT_MS = 5000

/**
 * Explains a fetch that died before any HTTP response. The checks of the §3.1
 * table run in order and the first verdict wins.
 *
 * @param {object} context
 * @param {string} context.url - the URL actually fetched: the proxied one when the
 *   proxy is on, because that is then what failed.
 * @param {boolean} context.proxied - re-words the `cors` verdict: a proxy answering
 *   without CORS headers is a proxy misconfiguration, not an API one.
 * @param {boolean} context.online - `navigator.onLine` at failure time (decision 7).
 * @param {string} context.pageProtocol - the page's own scheme, for the mixed-content check.
 * @param {(url: string, init: {signal: AbortSignal}) => Promise<unknown>} context.probe
 *   - injected like `fetchImpl` in `send()`.
 * @returns {Promise<{verdict: 'offline'|'mixed-content'|'cors'|'unreachable', proxied: boolean}>}
 */
export async function diagnoseFailure({
  url,
  proxied = false,
  online = globalThis.navigator?.onLine !== false,
  pageProtocol = globalThis.location?.protocol ?? '',
  probe = noCorsProbe,
  timeoutMs = PROBE_TIMEOUT_MS,
} = {}) {
  const verdict = (name) => ({ verdict: name, proxied: !!proxied })

  if (!online) return verdict('offline')
  if (isBlockedAsMixedContent(url, pageProtocol)) return verdict('mixed-content')
  return verdict((await isReachable(url, probe, timeoutMs)) ? 'cors' : 'unreachable')
}

async function isReachable(url, probe, timeoutMs) {
  const controller = new AbortController()
  let timer
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(false)
    }, timeoutMs)
  })
  try {
    return await Promise.race([
      Promise.resolve(probe(url, { signal: controller.signal })).then(
        () => true,
        () => false,
      ),
      timedOut,
    ])
  } finally {
    clearTimeout(timer)
  }
}

// `no-store`: a cached answer would not prove that the server is reachable now.
function noCorsProbe(url, { signal }) {
  return globalThis.fetch(url, {
    method: 'GET',
    mode: 'no-cors',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'follow',
    signal,
  })
}
