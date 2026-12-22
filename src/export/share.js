import { normalizeParamValue } from '../openapi/params.js'

function sanitizer(sensitiveVariables) {
  const vars = (sensitiveVariables ?? []).filter((v) => v.name && v.value)
  const cleanOne = (value) =>
    vars.reduce((acc, v) => acc.split(v.value).join(`{{${v.name}}}`), String(value ?? ''))
  return (value) => {
    if (Array.isArray(value)) return value.map(cleanOne)
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanOne(v)]))
    }
    return cleanOne(value)
  }
}

export function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(encoded) {
  const bin = atob(String(encoded).replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export function templatizeState(state, sensitiveVariables = []) {
  const clean = sanitizer(sensitiveVariables)
  const cleanValues = (obj) =>
    Object.fromEntries(Object.entries(obj ?? {}).map(([name, value]) => [name, clean(value)]))
  return {
    path: cleanValues(state.path),
    query: cleanValues(state.query),
    cookie: cleanValues(state.cookie),
    queryString: clean(state.queryString ?? ''),
    headers: (state.headers ?? [])
      .filter((r) => r.name)
      .map((r) => ({ name: r.name, value: clean(r.value) })),
    body: state.body != null ? clean(state.body) : null,
    mediaTypeIndex: state.mediaTypeIndex || 0,
    formFields: state.formFields?.length
      ? state.formFields.map((f) => ({ name: f.name, value: clean(f.value), fileName: f.fileName }))
      : null,
  }
}

export function encodeShareState(state, sensitiveVariables = []) {
  const clean = sanitizer(sensitiveVariables)
  const cleanValues = (obj) =>
    Object.fromEntries(Object.entries(obj ?? {}).map(([name, value]) => [name, clean(value)]))
  const payload = {
    v: 1,
    path: cleanValues(state.path),
    query: cleanValues(state.query),
    headers: (state.headers ?? []).filter((r) => r.name).map((r) => [r.name, clean(r.value)]),
    body: state.body != null && state.body !== '' ? clean(state.body) : undefined,
    mediaTypeIndex: state.mediaTypeIndex || undefined,
  }
  if (payload.mediaTypeIndex === undefined) delete payload.mediaTypeIndex
  if (payload.body === undefined) delete payload.body
  return toBase64Url(JSON.stringify(payload))
}

export function decodeShareState(encoded) {
  let payload
  try {
    payload = JSON.parse(fromBase64Url(encoded))
  } catch {
    return null
  }
  if (!payload || typeof payload !== 'object' || payload.v !== 1) return null
  const stringValues = (obj) =>
    Object.fromEntries(
      Object.entries(obj && typeof obj === 'object' ? obj : {})
        .map(([name, value]) => [name, normalizeParamValue(value)])
        .filter(([, value]) => value !== undefined),
    )
  return {
    path: stringValues(payload.path),
    query: stringValues(payload.query),
    headers: (Array.isArray(payload.headers) ? payload.headers : [])
      .filter((row) => Array.isArray(row) && row[0])
      .map(([name, value]) => ({ name: String(name), value: String(value ?? '') })),
    body: typeof payload.body === 'string' ? payload.body : null,
    mediaTypeIndex:
      Number.isInteger(payload.mediaTypeIndex) && payload.mediaTypeIndex >= 0
        ? payload.mediaTypeIndex
        : 0,
  }
}
