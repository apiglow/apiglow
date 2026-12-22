const DELIMITERS = {
  form: ',',
  simple: ',',
  spaceDelimited: ' ',
  pipeDelimited: '|',
  matrix: ',',
  label: '.',
}

// A parameter described by `content` is one serialized string: its schema describes what is
// inside, not how to spread it.
const isSpread = (param) => param?.mediaType === undefined

export function isMultiValue(param) {
  return isSpread(param) && param?.schema?.kind === 'array'
}

export function isObjectValue(param) {
  return isSpread(param) && param?.schema?.kind === 'object' && !!param.schema.properties?.length
}

export function findParam(op, location, name) {
  return op?.parameters?.find((p) => p.in === location && p.name === name) ?? null
}

export function listDelimiter(param) {
  return DELIMITERS[param?.style] ?? ','
}

export function toValueList(param, value) {
  if (Array.isArray(value)) return value.map((v) => String(v ?? ''))
  const raw = value === undefined || value === null ? '' : String(value)
  if (raw === '') return []
  if (!isMultiValue(param)) return [raw]
  return raw.split(DELIMITERS[param.style] ?? ',')
}

// Schema order, not input order: identical requests must produce the same URL.
export function toValueEntries(param, value) {
  const source = isPlainObject(value) ? value : entriesFromString(param, value)
  const declared = (param?.schema?.properties ?? []).map((p) => p.name)
  const names = [...declared, ...Object.keys(source).filter((n) => !declared.includes(n))]
  return names
    .filter((name) => source[name] !== undefined && source[name] !== null && source[name] !== '')
    .map((name) => [name, String(source[name])])
}

function entriesFromString(param, value) {
  const raw = value === undefined || value === null ? '' : String(value)
  if (raw === '') return {}
  const parts = raw.split(DELIMITERS[param?.style] ?? ',')
  const out = {}
  for (let i = 0; i + 1 < parts.length; i += 2) out[parts[i]] = parts[i + 1]
  return out
}

export function queryPairs(name, param, values) {
  if (!values.length) return []
  const style = param?.style ?? 'form'
  if (style === 'form' && (param?.explode ?? true)) return values.map((value) => [name, value])
  return [[name, values.join(DELIMITERS[style] ?? ',')]]
}

export function objectQueryPairs(name, param, entries) {
  if (!entries.length) return []
  const style = param?.style ?? 'form'
  if (style === 'deepObject') return entries.map(([key, value]) => [`${name}[${key}]`, value])
  if (style === 'form' && (param?.explode ?? true)) return entries
  return [[name, entries.flat().join(DELIMITERS[style] ?? ',')]]
}

export function pathValue(name, param, values) {
  const style = param?.style ?? 'simple'
  const explode = param?.explode ?? false
  const encoded = values.map((value) => encodeURIComponent(value))
  if (style === 'matrix') {
    return explode
      ? encoded.map((value) => `;${name}=${value}`).join('')
      : `;${name}=${encoded.join(',')}`
  }
  if (style === 'label') return `.${encoded.join(explode ? '.' : ',')}`
  return encoded.join(',')
}

export function objectPathValue(name, param, entries) {
  const style = param?.style ?? 'simple'
  const explode = param?.explode ?? false
  const encoded = entries.map(([key, value]) => [
    encodeURIComponent(key),
    encodeURIComponent(value),
  ])
  const exploded = encoded.map(([key, value]) => `${key}=${value}`)
  const flat = encoded.flat()
  if (style === 'matrix') {
    return explode ? `;${exploded.join(';')}` : `;${name}=${flat.join(',')}`
  }
  if (style === 'label') return explode ? `.${exploded.join('.')}` : `.${flat.join(',')}`
  return explode ? exploded.join(',') : flat.join(',')
}

const RESERVED_ESCAPES = new Map(
  ":/?#[]@!$&'()*+,;=".split('').map((char) => [encodeURIComponent(char), char]),
)

export function encodePair(name, value, { allowReserved = false } = {}) {
  if (!allowReserved) return new URLSearchParams([[name, value]]).toString()
  return `${encodeURIComponent(name)}=${allowReservedValue(value)}`
}

function allowReservedValue(value) {
  return encodeURIComponent(value).replace(
    /%[0-9A-F]{2}/gi,
    (encoded) => RESERVED_ESCAPES.get(encoded.toUpperCase()) ?? encoded,
  )
}

export function readQueryValues(searchParams, op = null) {
  const out = {}
  const taken = new Set()
  const declared = new Set(
    (op?.parameters ?? []).filter((p) => p.in === 'query').map((p) => p.name),
  )
  for (const param of op?.parameters ?? []) {
    if (param.in !== 'query' || !isObjectValue(param)) continue
    const value = readObjectParam(searchParams, param, taken, declared)
    if (value) out[param.name] = value
  }
  for (const name of new Set(searchParams.keys())) {
    if (taken.has(name)) continue
    const all = searchParams.getAll(name)
    const param = findParam(op, 'query', name)
    if (isMultiValue(param)) out[name] = all.length > 1 ? all : toValueList(param, all[0])
    else out[name] = all.length > 1 ? all : all[0]
  }
  return out
}

function readObjectParam(searchParams, param, taken, declared) {
  const out = {}
  const style = param.style ?? 'form'
  if (style === 'deepObject') {
    for (const key of searchParams.keys()) {
      const match = /^(.+)\[(.+)\]$/.exec(key)
      if (match?.[1] !== param.name) continue
      out[match[2]] = searchParams.get(key)
      taken.add(key)
    }
  } else if (style === 'form' && (param.explode ?? true)) {
    for (const prop of param.schema.properties ?? []) {
      if (!searchParams.has(prop.name) || taken.has(prop.name)) continue
      if (declared.has(prop.name)) continue
      out[prop.name] = searchParams.get(prop.name)
      taken.add(prop.name)
    }
  } else if (searchParams.has(param.name)) {
    Object.assign(out, entriesFromString(param, searchParams.get(param.name)))
    taken.add(param.name)
  }
  return Object.keys(out).length ? out : null
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isScalar = (value) => typeof value === 'string' || typeof value === 'number'

export function normalizeParamValue(value) {
  if (isScalar(value)) return String(value)
  if (Array.isArray(value)) return value.every(isScalar) ? value.map(String) : undefined
  if (isPlainObject(value)) {
    const entries = Object.entries(value)
    if (!entries.length || !entries.every(([, item]) => isScalar(item))) return undefined
    return Object.fromEntries(entries.map(([key, item]) => [key, String(item)]))
  }
  return undefined
}

export function paramValueTemplates(map) {
  return Object.values(map ?? {}).flatMap((value) =>
    value && typeof value === 'object' ? Object.values(value) : value,
  )
}
