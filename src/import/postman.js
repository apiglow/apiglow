import { makeDraft } from './draft.js'

const V21_RE = /collection\/v2\.1\.0/

const MAX_DEPTH = 12

export function parsePostman(input) {
  const { value, error } = readJson(input)
  if (error) return { requests: [], warnings: [], errors: [error] }
  if (!value || typeof value !== 'object' || !Array.isArray(value.item)) {
    return { requests: [], warnings: [], errors: [{ code: 'postman-invalid' }] }
  }
  const warnings = []
  const schema = typeof value.info?.schema === 'string' ? value.info.schema : ''
  if (!V21_RE.test(schema)) warnings.push({ code: 'postman-schema-unknown', schema })
  for (const variable of Array.isArray(value.variable) ? value.variable : []) {
    if (variable?.key) warnings.push({ code: 'postman-variable', name: String(variable.key) })
  }

  const requests = []
  collect(value.item, requests, 0)
  if (!requests.length) return { requests: [], warnings, errors: [{ code: 'import-no-request' }] }
  return { requests, warnings, errors: [] }
}

function collect(items, out, depth) {
  if (!Array.isArray(items) || depth > MAX_DEPTH) return
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    if (Array.isArray(item.item)) collect(item.item, out, depth + 1)
    else if (item.request) out.push(toDraft(item))
  }
}

function toDraft(item) {
  const request = typeof item.request === 'string' ? { url: item.request } : (item.request ?? {})
  const draft = makeDraft({
    name: typeof item.name === 'string' ? item.name : null,
    method: String(request.method ?? 'GET').toUpperCase(),
    url: readUrl(request.url),
  })
  for (const header of Array.isArray(request.header) ? request.header : []) {
    if (!header || typeof header !== 'object' || header.disabled === true) continue
    if (!header.key) continue
    draft.headers.push({ name: String(header.key), value: String(header.value ?? '') })
  }
  readBody(request.body, draft)
  readAuth(request.auth, draft)
  return draft
}

function readUrl(url) {
  if (typeof url === 'string') return substitutePathVariables(url, [])
  if (!url || typeof url !== 'object') return ''
  const variables = Array.isArray(url.variable) ? url.variable : []
  if (typeof url.raw === 'string') return substitutePathVariables(url.raw, variables)
  const host = Array.isArray(url.host) ? url.host.join('.') : (url.host ?? '')
  const path = Array.isArray(url.path) ? url.path.join('/') : (url.path ?? '')
  const query = (Array.isArray(url.query) ? url.query : [])
    .filter((q) => q?.key && q.disabled !== true)
    .map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value ?? '')}`)
    .join('&')
  const protocol = url.protocol ? `${url.protocol}://` : ''
  const port = url.port ? `:${url.port}` : ''
  const base = `${protocol}${host}${port}${path ? `/${path}` : ''}`
  return substitutePathVariables(query ? `${base}?${query}` : base, variables)
}

function substitutePathVariables(raw, variables) {
  let out = String(raw)
  for (const variable of variables) {
    if (!variable?.key || variable.value === undefined || variable.value === '') continue
    out = out.replaceAll(`:${variable.key}`, String(variable.value))
  }
  return out
}

function readBody(body, draft) {
  if (!body || typeof body !== 'object') return
  const mode = body.mode
  if (mode === 'raw') {
    draft.body = typeof body.raw === 'string' ? body.raw : ''
    draft.bodyMode = 'raw'
    return
  }
  if (mode === 'urlencoded' || mode === 'formdata') {
    const rows = Array.isArray(body[mode]) ? body[mode] : []
    draft.fields = rows
      .filter((row) => row && typeof row === 'object' && row.key && row.disabled !== true)
      .map((row) => ({
        name: String(row.key),
        value: row.type === 'file' ? '' : String(row.value ?? ''),
        fileName: row.type === 'file' ? fileName(row.src) : undefined,
      }))
    draft.bodyMode = mode
    return
  }
  if (mode === 'file') {
    draft.bodyMode = 'file'
    draft.warnings.push({ code: 'import-file-body', name: fileName(body.file?.src) ?? '' })
    return
  }
  if (mode === 'graphql') {
    draft.body = JSON.stringify({
      query: String(body.graphql?.query ?? ''),
      ...(body.graphql?.variables ? { variables: body.graphql.variables } : {}),
    })
    draft.bodyMode = 'raw'
    return
  }
  if (mode) draft.warnings.push({ code: 'postman-body-mode', mode: String(mode) })
}

function fileName(src) {
  if (typeof src !== 'string' || !src) return undefined
  return src.split(/[\\/]/).pop()
}

function readAuth(auth, draft) {
  if (!auth || typeof auth !== 'object' || !auth.type) return
  const entries = Object.fromEntries(
    (Array.isArray(auth[auth.type]) ? auth[auth.type] : [])
      .filter((row) => row?.key)
      .map((row) => [String(row.key), String(row.value ?? '')]),
  )
  if (auth.type === 'basic') {
    draft.auth = {
      scheme: 'basic',
      username: entries.username ?? '',
      password: entries.password ?? '',
    }
  } else if (auth.type === 'bearer') {
    draft.auth = { scheme: 'bearer', token: entries.token ?? '' }
  } else if (auth.type === 'apikey') {
    draft.auth = {
      scheme: 'apikey',
      name: entries.key ?? '',
      value: entries.value ?? '',
      in: entries.in === 'query' ? 'query' : 'header',
    }
  } else {
    draft.warnings.push({ code: 'import-auth-unsupported', scheme: String(auth.type) })
  }
}

export function readJson(input) {
  if (input && typeof input === 'object') return { value: input, error: null }
  const text = String(input ?? '').trim()
  if (!text) return { value: null, error: { code: 'import-empty' } }
  try {
    return { value: JSON.parse(text), error: null }
  } catch {
    return { value: null, error: { code: 'import-invalid-json' } }
  }
}
