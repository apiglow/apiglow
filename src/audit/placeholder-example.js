import { normalize } from './text.js'
import { deepEqual, isObject } from './value-check.js'

export function isPlaceholderExample(value, schema) {
  if (allowedConstant(value, schema)) return false
  if (typeof value === 'string') return isPlaceholderText(value)
  if (value === null || typeof value !== 'object') return false
  const state = { placeholders: 0 }
  return fillerOnly(value, schema, state, 0) && state.placeholders > 0
}

export function isRealExample(value, schema) {
  return value !== undefined && !isPlaceholderExample(value, schema)
}

export function isRealExampleObject(example, schema) {
  if (!example || typeof example !== 'object') return true
  const values = [example.value, example.dataValue].filter((value) => value !== undefined)
  return !values.length || values.some((value) => !isPlaceholderExample(value, schema))
}

export function hasRealExample(node, schema) {
  if (!isObject(node)) return false
  if (isRealExample(node.example, schema)) return true
  if (
    isObject(node.examples) &&
    Object.values(node.examples).some((example) => isRealExampleObject(example, schema))
  ) {
    return true
  }
  if (!isObject(schema)) return false
  if (isRealExample(schema.example, schema)) return true
  return (
    Array.isArray(schema.examples) && schema.examples.some((value) => isRealExample(value, schema))
  )
}

function fillerOnly(value, schema, state, depth) {
  if (depth > MAX_DEPTH) return false
  const entries = Array.isArray(value)
    ? value.map((item, index) => [item, itemSchema(schema, index)])
    : Object.entries(value).map(([key, item]) => [item, propertySchema(schema, key)])
  for (const [item, sub] of entries) {
    if (allowedConstant(item, sub)) return false
    if (typeof item === 'string' && item !== '') {
      if (!isPlaceholderText(item)) return false
      state.placeholders += 1
    } else if (item !== null && typeof item === 'object') {
      if (!fillerOnly(item, sub, state, depth + 1)) return false
    } else if (!FILLERS.has(item)) {
      return false
    }
  }
  return true
}

const FILLERS = new Set([0, false, true, ''])

const MAX_DEPTH = 32

function isPlaceholderText(text) {
  const normalized = normalize(text)
  return PLACEHOLDERS.has(normalized) || normalized.startsWith('lorem ipsum')
}

const PLACEHOLDERS = new Set([
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'todo',
  'to do',
  'tbd',
  'fixme',
  'xxx',
  'placeholder',
])

function allowedConstant(value, schema) {
  if (!isObject(schema)) return false
  if (schema.const !== undefined && deepEqual(schema.const, value)) return true
  return Array.isArray(schema.enum) && schema.enum.some((candidate) => deepEqual(candidate, value))
}

function propertySchema(schema, key) {
  return isObject(schema) && isObject(schema.properties) ? schema.properties[key] : undefined
}

function itemSchema(schema, index) {
  if (!isObject(schema)) return undefined
  if (Array.isArray(schema.prefixItems) && index < schema.prefixItems.length) {
    return schema.prefixItems[index]
  }
  return schema.items
}
