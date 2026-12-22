let routeSpecId = null

export function setRouteSpecId(specId) {
  routeSpecId = specId || null
}

function prefix() {
  return routeSpecId ? `#/s/${encodeURIComponent(routeSpecId)}` : '#'
}

const IMPORT_ROUTE = '/scenario-import'

const AUDIT_ROUTE = '/audit'

const OVERVIEW_ROUTE = '/overview'

const FIRST_CALL_ROUTE = '/first-call'

export function emptyRoute(specId = null) {
  return { specId, type: null, id: null, anchor: null, req: null, data: null }
}

export function parseHash(hash) {
  const [route, queryString] = String(hash ?? '').split('?')
  const params = queryString ? new URLSearchParams(queryString) : null
  const req = params?.get('req') ?? null
  const data = params?.get('d') ?? null
  let specId = null
  let rest = route
  const specMatch = /^#\/s\/([a-z0-9-]+)(?:\/(.*))?$/.exec(route)
  if (specMatch) {
    specId = specMatch[1]
    rest = `#/${specMatch[2] ?? ''}`
  }
  if (rest === `#${IMPORT_ROUTE}` || rest === `#${IMPORT_ROUTE}/`) {
    return { ...emptyRoute(specId), type: 'scenario-import', data: data || null }
  }
  if (rest === `#${AUDIT_ROUTE}` || rest === `#${AUDIT_ROUTE}/`) {
    return { ...emptyRoute(specId), type: 'audit' }
  }
  if (rest === `#${OVERVIEW_ROUTE}` || rest === `#${OVERVIEW_ROUTE}/`) {
    return { ...emptyRoute(specId), type: 'overview' }
  }
  if (rest === `#${FIRST_CALL_ROUTE}` || rest === `#${FIRST_CALL_ROUTE}/`) {
    return { ...emptyRoute(specId), type: 'first-call' }
  }
  const match = /^#\/(op|page|scenario)\/(.+)$/.exec(rest)
  if (!match) return emptyRoute(specId)
  const [id, ...segments] = match[2].split('/')
  if (!id) return emptyRoute(specId)
  return {
    specId,
    type: match[1],
    id: decodeURIComponent(id),
    anchor: segments.length ? decodeURIComponent(segments.join('/')) : null,
    req: req || null,
    data: null,
  }
}

export function parseSetupLink(hash) {
  const raw = String(hash ?? '')
  const cut = raw.indexOf('?')
  if (cut < 0) return { payload: null, scrubbedHash: raw }
  const route = raw.slice(0, cut)
  const kept = []
  let payload = null
  let found = false
  for (const part of raw.slice(cut + 1).split('&')) {
    if (part !== 'setup' && !part.startsWith('setup=')) {
      kept.push(part)
      continue
    }
    if (found) continue
    found = true
    const value = part.slice('setup='.length)
    try {
      payload = decodeURIComponent(value) || null
    } catch {
      payload = value || null
    }
  }
  if (!found) return { payload: null, scrubbedHash: raw }
  const rest = kept.join('&')
  const scrubbed = rest ? `${route}?${rest}` : route
  return { payload, scrubbedHash: scrubbed === '' || scrubbed === '#' ? '#/' : scrubbed }
}

export function opHash(id, anchor = null) {
  return `${prefix()}/op/${encodeURIComponent(id)}${anchor ? `/${encodeURIComponent(anchor)}` : ''}`
}

export function opShareHash(id, req) {
  return `${prefix()}/op/${encodeURIComponent(id)}?req=${req}`
}

export function scenarioHash(id) {
  return `${prefix()}/scenario/${encodeURIComponent(id)}`
}

export function scenarioImportHash(encoded) {
  return `${prefix()}${IMPORT_ROUTE}?d=${encoded}`
}

export function setupLinkHash(encoded) {
  return `${prefix()}/?setup=${encoded}`
}

export function auditHash() {
  return `${prefix()}${AUDIT_ROUTE}`
}

export function overviewHash() {
  return `${prefix()}${OVERVIEW_ROUTE}`
}

export function firstCallHash() {
  return `${prefix()}${FIRST_CALL_ROUTE}`
}

export function pageHash(slug, anchor = null) {
  return `${prefix()}/page/${encodeURIComponent(slug)}${anchor ? `/${encodeURIComponent(anchor)}` : ''}`
}

export function homeHash() {
  return routeSpecId ? `${prefix()}/` : '#/'
}

export function startRouter(onChange) {
  const emit = () => onChange(parseHash(window.location.hash))
  window.addEventListener('hashchange', emit)
  emit()
  return () => window.removeEventListener('hashchange', emit)
}
