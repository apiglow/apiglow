import { isFileSchema } from '../../openapi/body-kind.js'
import { enumOf, listOf } from '../../openapi/model.js'
import { sentProperties } from '../body-properties.js'
import { toolInputs, toolOperations } from '../tool-inputs.js'
import { isObject } from '../value-check.js'
import { SCHEMA_DEPTH } from '../schema-walk.js'

export const requestExample = {
  id: 'request-example',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    for (const entry of toolOperations(ctx)) {
      const seen = new Set()
      for (const input of toolInputs(entry)) {
        if (input.kind !== 'body' || !isObject(input.schema)) continue
        if (seen.has(input.schema) || sendsNothing(input.schema)) continue
        seen.add(input.schema)
        check(exemplified(input.schema), {
          op: entry,
          dataPath: input.dataPath,
          params: { mediaType: input.mediaType },
        })
      }
    }
  },
}

function sendsNothing(schema) {
  if (sentProperties(schema, '').length) return false
  return [schema, ...listOf(schema.allOf)].some(
    (member) => isObject(member?.properties) && Object.keys(member.properties).length > 0,
  )
}

function exemplified(schema, depth = 0, stack = new Set()) {
  if (!isObject(schema) || depth > SCHEMA_DEPTH || stack.has(schema)) return false
  if (carriesExample(schema) || isFileSchema(schema)) return true
  stack.add(schema)
  const result = shownByParts(schema, depth + 1, stack)
  stack.delete(schema)
  return result
}

function shownByParts(schema, depth, stack) {
  const properties = sentProperties(schema, '')
  if (properties.length) {
    return properties.every((property) => exemplified(property.schema, depth, stack))
  }
  if (isObject(schema.items)) return exemplified(schema.items, depth, stack)
  if (listsValues(schema)) return true
  return ['allOf', 'oneOf', 'anyOf'].some((keyword) =>
    listOf(schema[keyword]).some((member) => exemplified(member, depth, stack)),
  )
}

function listsValues(schema) {
  return Boolean(enumOf(schema)?.values.length)
}

function carriesExample(schema) {
  if (schema.example !== undefined) return true
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return true
  return listOf(schema.allOf).some(
    (member) =>
      isObject(member) &&
      (member.example !== undefined ||
        (Array.isArray(member.examples) && member.examples.length > 0)),
  )
}
