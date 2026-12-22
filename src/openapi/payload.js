export const PAYLOAD = 'payload'
const OBJECT = 'object'
const MAP = 'map'
const CALLBACKS = 'callbacks'
const EXAMPLES = 'examples'
const EXAMPLE = 'example'
const LINKS = 'links'
const LINK = 'link'

export const ROOT = OBJECT

const MAPS = new Set([
  'paths',
  'webhooks',
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependentSchemas',
  'schemas',
  'responses',
  'parameters',
  'headers',
  'content',
  'requestBodies',
  'securitySchemes',
  'pathItems',
  'mediaTypes',
  'variables',
  'encoding',
  'mapping',
  'scopes',
])

const PAYLOAD_FIELDS = new Set(['example', 'default', 'const', 'enum'])
const EXAMPLE_PAYLOAD = new Set(['value', 'dataValue', 'serializedValue'])
const LINK_PAYLOAD = new Set(['parameters', 'requestBody'])

export function childPosition(position, key, value) {
  switch (position) {
    case MAP:
      return OBJECT
    case CALLBACKS:
      return MAP
    case EXAMPLES:
      return EXAMPLE
    case LINKS:
      return LINK
    case EXAMPLE:
      if (EXAMPLE_PAYLOAD.has(key)) return PAYLOAD
      break
    case LINK:
      if (LINK_PAYLOAD.has(key)) return PAYLOAD
      break
  }
  if (PAYLOAD_FIELDS.has(key)) return PAYLOAD
  if (key === 'examples') return Array.isArray(value) ? PAYLOAD : EXAMPLES
  if (key === 'callbacks') return CALLBACKS
  if (key === 'links') return LINKS
  return MAPS.has(key) ? MAP : OBJECT
}

// A pointer carries no value: only an index after `examples` reveals a Schema's list rather than
// a map of Example Objects.
export function isPayloadPointer(path) {
  const hash = path.indexOf('#')
  const fragment = hash < 0 ? '' : path.slice(hash + 1)
  if (!fragment.startsWith('/')) return false
  const segments = fragment
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'))
  let position = ROOT
  for (const [index, key] of segments.entries()) {
    const next = segments[index + 1]
    position = childPosition(position, key, next !== undefined && /^\d+$/.test(next) ? [] : null)
    if (position === PAYLOAD) return true
  }
  return false
}
