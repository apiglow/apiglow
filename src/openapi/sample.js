import { mergeAllOf } from './all-of.js'
import { coerceDeep } from './coerce.js'
import { defaultVariant } from './model.js'

// Values reserved for documentation (RFC 5737, RFC 3849, example.com): keep them unroutable.
const FORMAT_SAMPLE = {
  'date-time': '2024-01-15T09:30:00Z',
  date: '2024-01-15',
  time: '09:30:00',
  duration: 'P3D',
  email: 'user@example.com',
  'idn-email': 'user@example.com',
  hostname: 'example.com',
  'idn-hostname': 'example.com',
  ipv4: '192.0.2.1',
  ipv6: '2001:db8::1',
  uri: 'https://example.com/resource',
  iri: 'https://example.com/resource',
  'uri-reference': '/resource',
  'uri-template': '/resource/{id}',
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  byte: 'ZXhhbXBsZQ==',
  password: 'pa55w0rd',
  'json-pointer': '/data/0',
  regex: '^[a-z]+$',
  binary: '',
}

const MAX_DEPTH = 2
const HARD_DEPTH = 12
const MAX_ITEMS = 3

export function formatSample(format) {
  return FORMAT_SAMPLE[format] || undefined
}

export function sampleValue(schema, { forResponse = false } = {}) {
  return build(schema, 0, forResponse)
}

function build(schema, depth, forResponse) {
  if (!schema || schema.circular || depth > HARD_DEPTH) return null
  // Scalars are exempt: a `null` in their place would violate their declared type.
  if (depth > MAX_DEPTH && (schema.kind === 'object' || schema.kind === 'array')) return null
  if (schema.examples?.length) return coerceDeep(schema.examples[0], schema)
  if (schema.default !== undefined) return coerceDeep(schema.default, schema)
  if (schema.enum?.length) return coerceDeep(schema.enum[0], schema)

  switch (schema.kind) {
    case 'object': {
      const obj = {}
      for (const prop of schema.properties ?? []) {
        if (forResponse ? prop.schema?.writeOnly : prop.schema?.readOnly) continue
        obj[prop.name] = build(prop.schema, depth + 1, forResponse)
      }
      return obj
    }
    case 'array': {
      if (schema.items === undefined && schema.contains) {
        const only = build(schema.contains, depth + 1, forResponse)
        return only === null ? [] : [only]
      }
      const item = build(schema.items, depth + 1, forResponse)
      if (item === null) return []
      const count = Math.min(Math.max(schema.minItems ?? 1, 1), MAX_ITEMS)
      return Array.from({ length: count }, () => item)
    }
    case 'composite': {
      const merged = mergeAllOf(schema)
      if (merged) return build(merged, depth, forResponse)
      const chosen = defaultVariant(schema)
      const variant = schema.composite.variants[chosen?.index ?? 0]
      let value
      if (!variant || ['object', 'array', 'composite'].includes(variant.kind)) {
        value = build(variant, depth + 1, forResponse)
      } else {
        const merged = { ...schema, kind: 'primitive', ...variant }
        delete merged.composite
        delete merged.discriminator
        value = build(merged, depth + 1, forResponse)
      }
      if (chosen && value && typeof value === 'object' && !Array.isArray(value)) {
        value[schema.discriminator.propertyName] = chosen.key
      }
      return value
    }
    default:
      return scalar(schema)
  }
}

function scalar(schema) {
  switch (schema.type) {
    case 'string':
      return stringSample(schema)
    case 'integer':
    case 'number':
      return numberSample(schema)
    case 'boolean':
      return false
    default:
      return null
  }
}

function stringSample(schema) {
  const encoded = schema.contentEncoding === 'base64' ? FORMAT_SAMPLE.byte : undefined
  let value = FORMAT_SAMPLE[schema.format] ?? encoded ?? 'string'
  if (schema.minLength > value.length) value = value.padEnd(schema.minLength, 'x')
  if (schema.maxLength !== undefined && value.length > schema.maxLength)
    value = value.slice(0, schema.maxLength)
  return value
}

function numberSample(schema) {
  let value = 0
  if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
    value = schema.exclusiveMinimum + 1
  if (schema.minimum !== undefined && value < schema.minimum) value = schema.minimum
  if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum)
    value = schema.exclusiveMaximum - 1
  if (schema.maximum !== undefined && value > schema.maximum) value = schema.maximum
  if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
    value = Math.ceil(value / schema.multipleOf) * schema.multipleOf
  }
  return schema.type === 'integer' ? Math.round(value) : value
}
