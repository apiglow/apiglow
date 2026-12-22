import { bodyKind, isFieldsKind } from '../../openapi/body-kind.js'
import { listOf } from '../../openapi/model.js'
import { compositionMembers, isObjectSchema, placeInput, saysNothing } from '../input-shape.js'
import { payloadChildren, toolInputs, toolOperations, walkInputSchema } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

export const freeFormInput = {
  id: 'free-form-input',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    const seen = new Set()
    const judged = new Set()
    const met = new Map()
    for (const entry of toolOperations(ctx)) {
      for (const input of toolInputs(entry)) {
        const form = input.kind === 'body' && isFieldsKind(bodyKind(input))
        if (!form && isObject(input.schema)) judged.add(input.schema)
        walkInputSchema(
          input.schema,
          input.dataPath,
          (schema, dataPath) => {
            met.set(schema, { entry, dataPath })
            const completed = new Set(completingMembers(schema))
            for (const [child] of payloadChildren(schema, dataPath)) {
              if (!completed.has(child)) judged.add(child)
            }
          },
          seen,
        )
      }
    }
    for (const [schema, { entry, dataPath }] of met) {
      if (!judged.has(schema) || !isObjectSchema(schema)) continue
      check(hasShape(schema), placeInput(ctx, entry, schema, dataPath))
    }
  },
}

function completingMembers(schema) {
  const members = compositionMembers(schema)
  if (ownShape(schema)) return members
  const branches = new Set(['oneOf', 'anyOf'].flatMap((keyword) => listOf(schema[keyword])))
  return members.filter((member) => !branches.has(member))
}

function hasShape(schema) {
  return ownShape(schema) || compositionMembers(schema).length > 0
}

function ownShape(schema) {
  if (nonEmpty(schema.properties) || nonEmpty(schema.patternProperties)) return true
  if (schema.propertyNames !== undefined) return true
  return !isOpen(schema.additionalProperties) || !isOpen(schema.unevaluatedProperties)
}

function isOpen(keyword) {
  return keyword === undefined || keyword === true || saysNothing(keyword)
}

function nonEmpty(map) {
  return isObject(map) && Object.keys(map).length > 0
}
