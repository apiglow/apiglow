import { placeOf } from '../locate.js'
import { OBJECTS } from '../openapi-objects.js'
import { pointer } from '../pointer.js'
import { SUBSCHEMA_MAP } from '../schema-keywords.js'

export const fieldWithoutValue = {
  id: 'field-without-value',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const report = (dataPath, field) =>
      check(false, { ...placeOf(ctx.operations, dataPath), dataPath, params: { field } })
    // From 3.1 a Schema `$ref` with siblings is listed twice, as a Reference and as a Schema.
    const done = new Set()
    for (const { type, expected, node, dataPath } of ctx.objects) {
      if (done.has(node)) continue
      done.add(node)
      const kind = type === 'Reference' ? expected : type
      for (const [key, value] of Object.entries(node)) {
        if (key.startsWith('x-')) continue
        const at = `${dataPath}${pointer(key)}`
        const members = kind === 'Schema' ? schemaMembers(key) : fieldMembers(kind, key)
        if (value === null) {
          if (members !== PAYLOAD) report(at, key)
        } else if (members === MAP && typeof value === 'object' && !Array.isArray(value)) {
          for (const [name, member] of Object.entries(value)) {
            if (member === null && !name.startsWith('x-')) report(`${at}${pointer(name)}`, name)
          }
        }
      }
    }
  },
}

const PAYLOAD = 'payload'
const MAP = 'map'

const SCHEMA_PAYLOADS = new Set(['example', 'default', 'const', 'enum'])

const SCHEMA_MAPS = new Set([...SUBSCHEMA_MAP, 'dependentRequired', 'dependencies'])

function schemaMembers(key) {
  if (SCHEMA_PAYLOADS.has(key)) return PAYLOAD
  return SCHEMA_MAPS.has(key) ? MAP : null
}

function fieldMembers(type, key) {
  const fields = OBJECTS[type] ?? {}
  if (!Object.hasOwn(fields, key)) return null
  const { kind } = fields[key]
  if (kind === 'any' || kind.map === 'any') return PAYLOAD
  return kind.map ? MAP : null
}
