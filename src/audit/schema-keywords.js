export const APPLIES_TO = {
  minLength: ['string'],
  maxLength: ['string'],
  pattern: ['string'],
  minimum: ['number', 'integer'],
  maximum: ['number', 'integer'],
  exclusiveMinimum: ['number', 'integer'],
  exclusiveMaximum: ['number', 'integer'],
  multipleOf: ['number', 'integer'],
  items: ['array'],
  prefixItems: ['array'],
  contains: ['array'],
  minContains: ['array'],
  maxContains: ['array'],
  minItems: ['array'],
  maxItems: ['array'],
  uniqueItems: ['array'],
  unevaluatedItems: ['array'],
  additionalItems: ['array'],
  properties: ['object'],
  additionalProperties: ['object'],
  patternProperties: ['object'],
  propertyNames: ['object'],
  required: ['object'],
  minProperties: ['object'],
  maxProperties: ['object'],
  dependentRequired: ['object'],
  dependentSchemas: ['object'],
  unevaluatedProperties: ['object'],
}

export const INSTANCE_TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']

export function declaredTypes(schema) {
  const { type } = schema
  if (type === undefined) return []
  const list = Array.isArray(type) ? type : [type]
  return list.every((t) => INSTANCE_TYPES.includes(t)) ? list : null
}

export const SCHEMA_KEYWORDS = new Set([
  '$schema',
  '$id',
  '$ref',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$recursiveRef',
  '$recursiveAnchor',
  '$vocabulary',
  '$comment',
  '$defs',
  'definitions',
  'dependencies',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'dependentSchemas',
  'prefixItems',
  'items',
  'additionalItems',
  'contains',
  'properties',
  'patternProperties',
  'additionalProperties',
  'propertyNames',
  'unevaluatedItems',
  'unevaluatedProperties',
  'type',
  'const',
  'enum',
  'multipleOf',
  'maximum',
  'exclusiveMaximum',
  'minimum',
  'exclusiveMinimum',
  'maxLength',
  'minLength',
  'pattern',
  'maxItems',
  'minItems',
  'uniqueItems',
  'maxContains',
  'minContains',
  'maxProperties',
  'minProperties',
  'required',
  'dependentRequired',
  'title',
  'description',
  'default',
  'deprecated',
  'readOnly',
  'writeOnly',
  'examples',
  'format',
  'contentEncoding',
  'contentMediaType',
  'contentSchema',
  'nullable',
  'discriminator',
  'xml',
  'externalDocs',
  'example',
])

export const SCHEMA_KEYWORDS_30 = new Set([
  '$ref',
  'title',
  'multipleOf',
  'maximum',
  'exclusiveMaximum',
  'minimum',
  'exclusiveMinimum',
  'maxLength',
  'minLength',
  'pattern',
  'maxItems',
  'minItems',
  'uniqueItems',
  'maxProperties',
  'minProperties',
  'required',
  'enum',
  'type',
  'allOf',
  'oneOf',
  'anyOf',
  'not',
  'items',
  'properties',
  'additionalProperties',
  'description',
  'format',
  'default',
  'nullable',
  'discriminator',
  'readOnly',
  'writeOnly',
  'xml',
  'externalDocs',
  'example',
  'deprecated',
])

export const DRAFT_ERA_KEYWORDS = new Set([
  'definitions',
  'dependencies',
  'additionalItems',
  '$recursiveRef',
  '$recursiveAnchor',
])

const PATTERNS = new Map()
const PATTERN_CACHE = 2000

export function compilePattern(source) {
  if (typeof source !== 'string') return null
  if (!PATTERNS.has(source)) {
    if (PATTERNS.size >= PATTERN_CACHE) PATTERNS.clear()
    PATTERNS.set(source, regexOf(source))
  }
  return PATTERNS.get(source)
}

function regexOf(source) {
  for (const flags of ['u', '']) {
    try {
      return new RegExp(source, flags)
    } catch {
      // Some patterns compile only without `u`.
    }
  }
  return null
}

export const SUBSCHEMA_ONE = [
  'additionalProperties',
  'items',
  'not',
  'if',
  'then',
  'else',
  'contains',
  'propertyNames',
  'unevaluatedProperties',
  'unevaluatedItems',
  'additionalItems',
  'contentSchema',
]
export const SUBSCHEMA_LIST = ['allOf', 'oneOf', 'anyOf', 'prefixItems']
export const SUBSCHEMA_MAP = [
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
]

export function* subschemas(schema) {
  const objectAt = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (objectAt(schema.properties)) {
    for (const [name, sub] of Object.entries(schema.properties)) yield [sub, 'properties', name]
  }
  for (const keyword of SUBSCHEMA_ONE) {
    const value = schema[keyword]
    if (keyword === 'items' && Array.isArray(value)) {
      for (const [index, sub] of value.entries()) yield [sub, keyword, index]
    } else if (objectAt(value)) yield [value, keyword]
  }
  for (const keyword of SUBSCHEMA_LIST) {
    if (!Array.isArray(schema[keyword])) continue
    for (const [index, sub] of schema[keyword].entries()) yield [sub, keyword, index]
  }
  for (const keyword of SUBSCHEMA_MAP) {
    if (keyword === 'properties' || !objectAt(schema[keyword])) continue
    for (const [name, sub] of Object.entries(schema[keyword])) yield [sub, keyword, name]
  }
}

const BINARY_MEDIA =
  /^(image|audio|video|font)\/|^application\/(octet-stream|pdf|zip|gzip|x-tar|vnd\.)/i

export function isBinarySchema(schema) {
  if (schema?.format === 'binary') return true
  return (
    typeof schema?.contentMediaType === 'string' &&
    schema.contentEncoding === undefined &&
    BINARY_MEDIA.test(schema.contentMediaType)
  )
}
