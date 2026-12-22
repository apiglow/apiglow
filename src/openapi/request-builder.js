import { serverUrl } from './servers.js'
import { interpolate } from '../env/interpolate.js'
import { bodyKind } from './body-kind.js'
import { canHaveBody } from './methods.js'
import {
  encodePair,
  findParam,
  isObjectValue,
  objectPathValue,
  objectQueryPairs,
  pathValue,
  queryPairs,
  readQueryValues,
  toValueEntries,
  toValueList,
} from './params.js'

const JSON_MEDIA_RE = /json/i

export function effectiveBaseUrl(op, baseUrl) {
  return op?.servers?.[0] ? serverUrl(op.servers[0]) : (baseUrl ?? '')
}

export function buildRequest({
  op,
  baseUrl = '',
  pathValues = {},
  queryValues = {},
  cookieValues = {},
  emptyValues = [],
  queryString = '',
  headerRows = [],
  body = '',
  formFields = null,
  // Only its name, size and type are read: the File itself must never reach the history or a
  // share link.
  file = null,
  mediaType = null,
  bodySchema = null,
  encodings = null,
  authInjection = null,
  variables = {},
}) {
  const missing = new Set()
  const used = new Map()
  const errors = []
  const resolve = (template) => {
    const r = interpolate(template, variables)
    for (const name of r.missing) missing.add(name)
    for (const u of r.used) used.set(u.name, u)
    return r.value
  }

  const base = resolve(effectiveBaseUrl(op, baseUrl)).replace(/\/+$/, '')
  // Split before interpolating: a variable that resolves to `a,b` is one element, not two.
  const buckets = { path: pathValues, query: queryValues, cookie: cookieValues }
  const rawValue = (location, name) => buckets[location]?.[name]
  const resolveValues = (location, name, param) =>
    toValueList(param, rawValue(location, name))
      .map((value) => resolve(value))
      .filter((value) => value !== '')
  const resolveEntries = (location, name, param) =>
    toValueEntries(param, rawValue(location, name)).map(([key, value]) => [key, resolve(value)])
  const path = op.path.replace(/\{([^}]+)\}/g, (raw, name) => {
    const param = findParam(op, 'path', name)
    if (isObjectValue(param)) {
      const entries = resolveEntries('path', name, param)
      if (!entries.length) {
        errors.push({ code: 'path-param-missing', name })
        return raw
      }
      return objectPathValue(name, param, entries)
    }
    const values = resolveValues('path', name, param)
    if (!values.length) {
      errors.push({ code: 'path-param-missing', name })
      return raw
    }
    return pathValue(name, param, values)
  })
  let url = base + path

  const search = []
  const hasQuery = (name) => search.some(([key]) => key === name)
  for (const name of new Set([...emptyValues, ...Object.keys(queryValues)])) {
    const param = findParam(op, 'query', name)
    const pairs = isObjectValue(param)
      ? objectQueryPairs(name, param, resolveEntries('query', name, param))
      : queryPairs(name, param, resolveValues('query', name, param))
    if (!pairs.length && emptyValues.includes(name)) pairs.push([name, ''])
    for (const [key, value] of pairs) search.push([key, value, param?.allowReserved])
  }
  for (const [name, value] of Object.entries(authInjection?.query ?? {})) {
    if (!hasQuery(name)) search.push([name, value])
  }
  // Sent as written: re-encoding it as key/value pairs would corrupt a JSONPath or GraphQL query.
  const rawQueryString = resolve(String(queryString ?? '')).replace(/^[?&]+/, '')
  const qs = [
    rawQueryString,
    ...search.map(([name, value, allowReserved]) => encodePair(name, value, { allowReserved })),
  ]
    .filter(Boolean)
    .join('&')
  if (qs) url += (url.includes('?') ? '&' : '?') + qs

  // Auth first: a header typed by the user must replace the injected one.
  const headers = {}
  const setHeader = (name, value) => {
    const existing = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase())
    if (existing) delete headers[existing]
    headers[name] = value
  }
  for (const [name, value] of Object.entries(authInjection?.headers ?? {})) setHeader(name, value)
  for (const u of authInjection?.used ?? []) used.set(u.name, u)
  for (const name of authInjection?.missing ?? []) missing.add(name)
  const cookies = []
  for (const name of Object.keys(cookieValues)) {
    const param = findParam(op, 'cookie', name)
    const flat = { ...param, explode: false }
    const pairs = isObjectValue(param)
      ? objectQueryPairs(name, flat, resolveEntries('cookie', name, param))
      : queryPairs(name, flat, resolveValues('cookie', name, param))
    for (const [key, value] of pairs) cookies.push([key, value])
  }
  for (const [name, value] of Object.entries(authInjection?.cookies ?? {})) {
    if (!cookies.some(([key]) => key === name)) cookies.push([name, value])
  }
  if (cookies.length) setHeader('Cookie', cookies.map(([k, v]) => `${k}=${v}`).join('; '))
  for (const row of headerRows) {
    if (!row.name || row.value === '' || row.value === undefined) continue
    setHeader(resolve(String(row.name)), resolve(String(row.value)))
  }

  const kind = bodyKind({ mediaType })
  // The cURL export shows a GET or HEAD body that fetch never sends: its errors must not block
  // the send.
  const bodySent = canHaveBody(op.verb ?? op.method)
  const bodyError = (error) => {
    if (bodySent) errors.push(error)
  }
  const resolveBody = (template) => {
    if (bodySent) return resolve(template)
    const r = interpolate(template, variables)
    for (const u of r.used) used.set(u.name, u)
    return r.value
  }
  const setContentType = () => {
    if (mediaType && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = mediaType
    }
  }
  let form = null
  let resolvedBody = null
  let bodyFile = null
  if (formFields) {
    const encodingOf = (name) => encodings?.find((e) => e.property === name) ?? null
    const fields = formFields
      .map((f) => {
        const encoding = encodingOf(f.name)
        const partHeaders = (encoding?.headers ?? [])
          .filter((h) => h.value !== undefined)
          .map((h) => ({ name: h.name, value: String(h.value) }))
        const extras = {
          ...(encoding?.contentType ? { contentType: encoding.contentType } : {}),
          ...(partHeaders.length ? { headers: partHeaders } : {}),
        }
        return f.fileName
          ? { name: f.name, fileName: f.fileName, ...extras }
          : { name: f.name, value: resolveBody(String(f.value ?? '')), ...extras }
      })
      .filter((f) => f.fileName || f.value !== '')
    for (const field of bodySchema?.required ?? []) {
      if (!fields.some((f) => f.name === field))
        bodyError({ code: 'body-missing-required', name: field })
    }
    if (kind === 'urlencoded') {
      const properties = bodySchema?.properties ?? []
      resolvedBody = fields
        .flatMap((f) => {
          const encoding = encodingOf(f.name)
          const as = {
            style: encoding?.style ?? 'form',
            explode: encoding?.explode ?? true,
            schema: properties.find((p) => p.name === f.name)?.schema,
          }
          const pairs = isObjectValue(as)
            ? objectQueryPairs(f.name, as, toValueEntries(as, f.value))
            : queryPairs(f.name, as, toValueList(as, f.value))
          return pairs.map(([name, value]) =>
            encodePair(name, value, { allowReserved: encoding?.allowReserved }),
          )
        })
        .join('&')
      setContentType()
    } else {
      form = fields
    }
  } else if (file) {
    bodyFile = { name: file.name, size: file.size, type: file.type }
    setContentType()
  } else if (body !== '' && body !== undefined && body !== null) {
    resolvedBody = resolveBody(String(body))
    if (JSON_MEDIA_RE.test(mediaType ?? '') && missing.size === 0) {
      try {
        const parsed = JSON.parse(resolvedBody)
        for (const field of bodySchema?.required ?? []) {
          if (parsed && typeof parsed === 'object' && !(field in parsed)) {
            bodyError({ code: 'body-missing-required', name: field })
          }
        }
      } catch {
        bodyError({ code: 'body-invalid-json' })
      }
    }
    setContentType()
  } else if (kind === 'binary' && op.requestBody?.required) {
    bodyError({ code: 'body-file-missing' })
  }

  return {
    method: op.verb ?? op.method,
    url,
    headers,
    body: resolvedBody,
    form,
    file: bodyFile,
    hasCookies: cookies.length > 0,
    missing: [...missing],
    errors,
    used: [...used.values()],
    authInjection,
  }
}

export function applyProxy(proxyUrl, targetUrl) {
  return proxyUrl.replace(/\{\{\s*target\s*\}\}/g, encodeURIComponent(targetUrl))
}

export function extractPathValues(opPath, url) {
  let pathname
  try {
    pathname = new URL(url, 'http://placeholder.invalid').pathname
  } catch {
    return {}
  }
  const urlSegments = pathname.split('/').filter(Boolean)
  const templateSegments = String(opPath ?? '')
    .split('/')
    .filter(Boolean)
  const tail = urlSegments.slice(-templateSegments.length)
  const out = {}
  templateSegments.forEach((segment, i) => {
    const match = /^\{(.+)\}$/.exec(segment)
    if (match && tail[i] !== undefined) out[match[1]] = decodeURIComponent(tail[i])
  })
  return out
}

export function extractQueryValues(url, op = null) {
  try {
    return readQueryValues(new URL(url, 'http://placeholder.invalid').searchParams, op)
  } catch {
    return null
  }
}

export function followRequest(entry, url) {
  return storedRequest(entry, { url })
}

export function conditionalRequest(entry, { etag, lastModified }) {
  const [name, value] = etag ? ['If-None-Match', etag] : ['If-Modified-Since', lastModified]
  return storedRequest(entry, {
    headers: { ...withoutHeader(entry.request?.headers, name), [name]: value },
  })
}

function storedRequest(entry, over) {
  return {
    method: entry.request?.method ?? entry.method,
    url: entry.request?.url ?? '',
    headers: entry.request?.headers ?? {},
    body: null,
    form: null,
    file: null,
    missing: [],
    errors: [],
    used: entry.usedVariables ?? [],
    ...over,
  }
}

function withoutHeader(headers, name) {
  const dropped = name.toLowerCase()
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([key]) => key.toLowerCase() !== dropped),
  )
}
