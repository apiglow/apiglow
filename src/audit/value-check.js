export function checkValueType(value, schema) {
  const types = declaredTypes(schema)
  if (!types.length) return null
  return types.some((type) => valueIsType(value, type))
}

export function describeValue(value) {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > 40 ? `${text.slice(0, 39)}…` : text
}

// OAS 3.0.4: `nullable` takes effect only next to a `type`.
function declaredTypes(schema) {
  const declared = Array.isArray(schema.type)
    ? schema.type
    : typeof schema.type === 'string'
      ? [schema.type]
      : []
  const types = declared.filter((type) => typeof type === 'string')
  if (schema.nullable === true && types.length && !types.includes('null')) types.push('null')
  return types
}

export function valueIsType(value, type) {
  switch (type) {
    case 'null':
      return value === null
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isObject(value)
    default:
      // Unknown type: no verdict rather than a false failure.
      return true
  }
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function numericBounds(schema) {
  let { minimum, maximum } = schema
  let { exclusiveMinimum, exclusiveMaximum } = schema
  if (typeof exclusiveMinimum === 'boolean') {
    exclusiveMinimum = exclusiveMinimum ? minimum : undefined
    if (exclusiveMinimum !== undefined) minimum = undefined
  }
  if (typeof exclusiveMaximum === 'boolean') {
    exclusiveMaximum = exclusiveMaximum ? maximum : undefined
    if (exclusiveMaximum !== undefined) maximum = undefined
  }
  const numeric = (bound) => (typeof bound === 'number' ? bound : undefined)
  return {
    minimum: numeric(minimum),
    maximum: numeric(maximum),
    exclusiveMinimum: numeric(exclusiveMinimum),
    exclusiveMaximum: numeric(exclusiveMaximum),
  }
}

export function deepEqual(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysA.every((key) => key in b && deepEqual(a[key], b[key]))
}
