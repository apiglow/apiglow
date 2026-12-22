const MAX_COMPOSITE_DEPTH = 3
const MAX_DEPTH = 8

export function acceptedTypes(schema, depth = 0, out = new Set()) {
  if (!schema || depth > MAX_COMPOSITE_DEPTH || (depth > 0 && schema.circular)) return out
  for (const type of schema.types ?? (schema.type ? [schema.type] : [])) out.add(type)
  if (schema.nullable) out.add('null')
  for (const variant of schema.composite?.variants ?? []) acceptedTypes(variant, depth + 1, out)
  return out
}

function matchesType(value, type) {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    case 'object':
      return isPlainObject(value)
    case 'array':
      return Array.isArray(value)
    default:
      return false
  }
}

// Order matters: `integer` before `number` keeps "20" an integer, and `string` comes last because
// everything converts to it.
const CONVERSION_ORDER = ['integer', 'number', 'boolean', 'object', 'array', 'string']

function convert(value, type) {
  switch (type) {
    case 'integer':
    case 'number': {
      if (typeof value !== 'string' && typeof value !== 'number') return undefined
      const raw = typeof value === 'string' ? value.trim() : value
      if (raw === '') return undefined
      const n = Number(raw)
      if (!Number.isFinite(n)) return undefined
      if (type === 'integer' && !Number.isInteger(n)) return undefined
      return n
    }
    case 'boolean': {
      if (typeof value !== 'string') return undefined
      const v = value.trim().toLowerCase()
      return v === 'true' ? true : v === 'false' ? false : undefined
    }
    case 'object':
    case 'array': {
      const parsed = parseJson(value)
      return matchesType(parsed, type) ? parsed : undefined
    }
    case 'string':
      return typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined
    default:
      return undefined
  }
}

function parseJson(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!/^[[{]/.test(trimmed)) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

export function coerceValue(value, schema) {
  if (typeof value === 'string' && Array.isArray(schema?.enum)) {
    const index = schema.enum.findIndex((v) => String(v) === value)
    if (index >= 0) return schema.enum[index]
  }
  const types = acceptedTypes(schema)
  if (!types.size) return value
  for (const type of types) if (matchesType(value, type)) return value
  for (const type of CONVERSION_ORDER) {
    if (!types.has(type)) continue
    const converted = convert(value, type)
    if (converted !== undefined) return converted
  }
  return value
}

export function coerceDeep(value, schema, depth = 0) {
  if (!schema || depth > MAX_DEPTH) return value
  if (Array.isArray(value)) {
    const items = itemsSchemaOf(schema)
    return items ? value.map((item) => coerceDeep(item, items, depth + 1)) : value
  }
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, child] of Object.entries(value)) {
      const childSchema = propertySchemaOf(schema, key)
      out[key] = childSchema ? coerceDeep(child, childSchema, depth + 1) : child
    }
    return out
  }
  const coerced = coerceValue(value, schema)
  if (coerced !== value && (isPlainObject(coerced) || Array.isArray(coerced))) {
    return coerceDeep(coerced, schema, depth + 1)
  }
  return coerced
}

function propertySchemaOf(schema, name, depth = 0) {
  if (!schema || depth > MAX_COMPOSITE_DEPTH || (depth > 0 && schema.circular)) return null
  const prop = schema.properties?.find((p) => p.name === name)
  if (prop) return prop.schema
  for (const variant of schema.composite?.variants ?? []) {
    const found = propertySchemaOf(variant, name, depth + 1)
    if (found) return found
  }
  return typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null
}

function itemsSchemaOf(schema, depth = 0) {
  if (!schema || depth > MAX_COMPOSITE_DEPTH || (depth > 0 && schema.circular)) return null
  if (schema.items) return schema.items
  for (const variant of schema.composite?.variants ?? []) {
    const found = itemsSchemaOf(variant, depth + 1)
    if (found) return found
  }
  return null
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
