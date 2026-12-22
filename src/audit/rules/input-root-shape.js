import { bodyKind } from '../../openapi/body-kind.js'
import { listOf } from '../../openapi/model.js'
import { valueTypes } from '../input-shape.js'
import { toolInputs, toolOperations } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

const MAX_MEMBER_DEPTH = 3

export const inputRootShape = {
  id: 'input-root-shape',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    for (const entry of toolOperations(ctx)) {
      for (const input of toolInputs(entry)) {
        if (input.kind !== 'body' || bodyKind(input) !== 'json') continue
        const shape = rootShape(input.schema, 0)
        if (shape === null) continue
        check(shape === 'object', {
          op: entry,
          dataPath: input.dataPath,
          params: { shape, mediaType: input.mediaType },
        })
      }
    }
  },
}

function rootShape(schema, depth) {
  if (!isObject(schema)) return null
  const shape = statedShape(schema, depth)
  if (shape === 'object') return shape
  // Only the body's own `oneOf` / `anyOf` becomes the tool's root, never one inside an `allOf`
  // member.
  for (const keyword of depth === 0 ? ['oneOf', 'anyOf'] : []) {
    if (listOf(schema[keyword]).length) return keyword
  }
  return shape
}

function statedShape(schema, depth) {
  const types = valueTypes(schema)
  if (types.length) return types.includes('object') ? 'object' : types[0]
  if (depth >= MAX_MEMBER_DEPTH) return null
  const shapes = listOf(schema.allOf)
    .map((member) => rootShape(member, depth + 1))
    .filter((shape) => shape !== null)
  if (!shapes.length) return null
  return shapes.find((shape) => shape !== 'object') ?? 'object'
}
