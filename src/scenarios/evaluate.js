// json-p3 has no `exports` map: a bare specifier resolves to a different file under Vite and
// Vitest.
import { JSONPathEnvironment } from 'json-p3/dist/json-p3.esm.js'
import { resolvePointer } from './pointer.js'

export const STATUS_CLASS_RE = /^([1-5])xx$/i

export function parseJsonBody(response) {
  const body = response?.body
  if (typeof body !== 'string' || body.trim() === '') return { ok: false, value: undefined }
  try {
    return { ok: true, value: JSON.parse(body) }
  } catch {
    return { ok: false, value: undefined }
  }
}

export function jsonBodyReader(response) {
  let parsed = null
  return () => (parsed ??= parseJsonBody(response))
}

export function headerValue(response, name) {
  const wanted = String(name ?? '')
    .trim()
    .toLowerCase()
  if (!wanted) return { found: false, value: undefined }
  for (const [key, value] of response?.headers ?? []) {
    if (String(key).toLowerCase() === wanted) return { found: true, value }
  }
  return { found: false, value: undefined }
}

export function statusRange(expected) {
  if (expected === undefined || expected === null || expected === '') return { min: 200, max: 299 }
  const asClass = STATUS_CLASS_RE.exec(String(expected))
  if (asClass) {
    const hundreds = Number(asClass[1]) * 100
    return { min: hundreds, max: hundreds + 99 }
  }
  const exact = Number(expected)
  return { min: exact, max: exact }
}

export function statusMatches(expected, status) {
  const { min, max } = statusRange(expected)
  return status >= min && status <= max
}

export function activeAssertions(expect) {
  return (expect?.assertions ?? []).filter((assertion) => {
    if (assertion?.op === 'matches') return String(assertion?.query ?? '').trim() !== ''
    if (String(assertion?.pointer ?? '').trim() === '') return false
    // Not trimmed, unlike a pointer: a space is a valid pattern.
    return assertion?.op !== 'regex' || String(assertion?.value ?? '') !== ''
  })
}

const MAX_QUERY_DEPTH = 500
const JSONPATH = new JSONPathEnvironment({ maxRecursionDepth: MAX_QUERY_DEPTH })

function queryMatches(root, expression) {
  const { found, code } = queryFirst(root, expression)
  if (code) return { ok: false, code }
  return { ok: found, code: null }
}

function queryFirst(root, expression) {
  let query
  try {
    query = JSONPATH.compile(String(expression ?? ''))
  } catch {
    return { found: false, value: undefined, code: 'query-invalid' }
  }
  try {
    for (const node of query.lazyQuery(root)) {
      return { found: true, value: node.value, code: null }
    }
  } catch {
    return { found: false, value: undefined, code: 'query-failed' }
  }
  return { found: false, value: undefined, code: null }
}

const MAX_REGEX_SUBJECT = 100_000

function regexMatches(value, pattern) {
  let expression
  try {
    expression = new RegExp(String(pattern ?? ''))
  } catch {
    return { ok: false, code: 'pattern-invalid' }
  }
  const subject = valueText(value)
  if (subject.length > MAX_REGEX_SUBJECT) return { ok: false, code: 'value-too-long' }
  return { ok: expression.test(subject), code: null }
}

function valueText(value) {
  if (value !== null && typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return String(value)
}

function looseEquals(actual, expected) {
  if (actual !== null && typeof actual === 'object') {
    try {
      return JSON.stringify(actual) === JSON.stringify(expected)
    } catch {
      return false
    }
  }
  if (expected !== null && typeof expected === 'object') return false
  return String(actual) === String(expected)
}

export function evaluateExpect(expect, response, readBody = jsonBodyReader(response)) {
  const checks = [
    {
      kind: 'status',
      expected: expect?.status ?? '2xx',
      actual: response?.status ?? null,
      ok: statusMatches(expect?.status, response?.status ?? 0),
    },
  ]
  const assertions = activeAssertions(expect)
  if (assertions.length) {
    const parsed = readBody()
    for (const assertion of assertions) {
      const check = {
        kind: 'assertion',
        pointer: assertion.pointer,
        op: assertion.op,
        expected: assertion.value,
        query: assertion.query,
      }
      if (!parsed.ok) {
        checks.push({ ...check, ok: false, actual: undefined, code: 'body-not-json' })
        continue
      }
      if (assertion.op === 'matches') {
        const { ok, code } = queryMatches(parsed.value, assertion.query)
        checks.push({ ...check, ok, actual: undefined, ...(code ? { code } : {}) })
        continue
      }
      const { found, value } = resolvePointer(parsed.value, assertion.pointer)
      if (!found) {
        checks.push({ ...check, ok: false, actual: undefined, code: 'pointer-not-found' })
        continue
      }
      if (assertion.op === 'regex') {
        const { ok, code } = regexMatches(value, assertion.value)
        checks.push({ ...check, ok, actual: value, ...(code ? { code } : {}) })
        continue
      }
      const ok = assertion.op === 'equals' ? looseEquals(value, assertion.value) : true
      checks.push({ ...check, ok, actual: value })
    }
  }
  return { ok: checks.every((c) => c.ok), checks }
}

function variableValue(raw) {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'object') {
    try {
      return JSON.stringify(raw)
    } catch {
      return null
    }
  }
  const value = String(raw)
  return value === '' ? null : value
}

export function applyExtracts(extracts, response, readBody = jsonBodyReader(response)) {
  const results = []
  const values = {}
  const parsed = (extracts ?? []).some((e) => e.source !== 'header') ? readBody() : { ok: false }
  for (const extract of extracts ?? []) {
    const base = {
      name: extract.name,
      source: extract.source,
      pointer: extract.pointer,
      query: extract.query,
      persist: extract.persist === true,
      sensitive: extract.sensitive === true,
    }
    let entry
    if (extract.source === 'header') {
      const { found, value } = headerValue(response, extract.pointer)
      entry = finish(base, found ? value : undefined, found ? null : 'header-missing')
    } else if (!parsed.ok) {
      entry = finish(base, undefined, 'body-not-json')
    } else if (extract.query) {
      const { found, value, code } = queryFirst(parsed.value, extract.query)
      entry = finish(base, found ? value : undefined, code ?? (found ? null : 'query-no-match'))
    } else {
      const { found, value } = resolvePointer(parsed.value, extract.pointer)
      entry = finish(base, found ? value : undefined, found ? null : 'pointer-not-found')
    }
    results.push(entry)
    if (entry.ok) values[entry.name] = { value: entry.value, sensitive: entry.sensitive }
  }
  return { values, results, ok: results.every((r) => r.ok) }
}

function finish(result, raw, code) {
  if (code) return { ...result, ok: false, code, raw: undefined, value: undefined }
  const value = variableValue(raw)
  if (value === null) return { ...result, ok: false, code: 'value-empty', raw, value: undefined }
  return { ...result, ok: true, code: null, raw, value }
}
