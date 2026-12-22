import { inferType, listOf } from '../openapi/model.js'
import { placeOf } from './locate.js'
import { isObject } from './value-check.js'

const OBJECT_KEYWORDS = [
  'properties',
  'additionalProperties',
  'required',
  'minProperties',
  'patternProperties',
  'propertyNames',
  'dependentRequired',
  'dependentSchemas',
]
const ARRAY_KEYWORDS = ['items', 'prefixItems', 'contains']

// `$ref` belongs here: only an unresolved one survives dereferencing, and `ref-resolves` reports
// it.
const SAYING_KEYWORDS = [
  'type',
  'enum',
  'const',
  ...OBJECT_KEYWORDS,
  ...ARRAY_KEYWORDS,
  'allOf',
  'oneOf',
  'anyOf',
  'not',
  'if',
  '$ref',
]

export function saysNothing(schema) {
  if (schema === true) return true
  if (!isObject(schema)) return false
  if (schema.format === 'binary') return false
  return !SAYING_KEYWORDS.some((keyword) => schema[keyword] !== undefined)
}

export function valueTypes(schema) {
  if (!isObject(schema)) return []
  const declared = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(
    (type) => typeof type === 'string' && type !== 'null',
  )
  if (declared.length || schema.type !== undefined) return declared
  const inferred = inferType(schema)
  return inferred ? [inferred] : []
}

export function isObjectSchema(schema) {
  return valueTypes(schema).includes('object')
}

export function compositionMembers(schema) {
  return [
    ...['allOf', 'oneOf', 'anyOf'].flatMap((keyword) => listOf(schema[keyword])),
    schema.then,
    schema.else,
    ...(isObject(schema.dependentSchemas) ? Object.values(schema.dependentSchemas) : []),
  ].filter(isObject)
}

export function placeInput(ctx, entry, schema, dataPath) {
  const site = schemaSites(ctx).get(schema)
  if (site && !site.op) return { op: null, location: site.location, dataPath: site.dataPath }
  return entry ? { op: entry, dataPath } : { ...placeOf(ctx.operations, dataPath), dataPath }
}

const SITES = new WeakMap()

function schemaSites(ctx) {
  let sites = SITES.get(ctx)
  if (!sites) {
    sites = new Map(ctx.schemas.map((site) => [site.schema, site]))
    SITES.set(ctx, sites)
  }
  return sites
}
