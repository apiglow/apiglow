import { listOf } from '../../openapi/model.js'
import { placeInput } from '../input-shape.js'
import { pointer } from '../pointer.js'
import { operationContents, SCHEMA_DEPTH } from '../schema-walk.js'
import { payloadChildren } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

export const sensitiveFieldExposure = {
  id: 'sensitive-field-exposure',
  category: 'security',
  severity: 'warning',
  run(ctx, check) {
    const seen = new Set()
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation') continue
      for (const { kind, content, dataPath } of operationContents(entry)) {
        if (kind !== 'response') continue
        const visit = (schema, path) => {
          check(writeOnly(schema), placeInput(ctx, entry, schema, path))
        }
        walkResponseSchema(content.schema, `${dataPath}/schema`, visit, seen)
        walkResponseSchema(content.itemSchema, `${dataPath}/itemSchema`, visit, seen)
      }
    }
  },
}

function walkResponseSchema(root, dataPath, visit, seen) {
  const walk = (schema, path, depth) => {
    if (!isObject(schema) || depth > SCHEMA_DEPTH || seen.has(schema)) return
    seen.add(schema)
    if (password(schema)) return visit(schema, path)
    if (writeOnly(schema)) return
    // `payloadChildren` skips `writeOnly` properties, but a password one must still count as a
    // passing check.
    if (isObject(schema.properties)) {
      for (const [name, sub] of Object.entries(schema.properties)) {
        if (isObject(sub) && sub.writeOnly === true && password(sub))
          walk(sub, `${path}${pointer('properties', name)}`, depth + 1)
      }
    }
    for (const [child, childPath] of payloadChildren(schema, path, 'response'))
      walk(child, childPath, depth + 1)
  }
  walk(root, dataPath, 0)
}

function password(schema) {
  return saysOwnOrAllOf(schema, (part) => part.format === 'password')
}

function writeOnly(schema) {
  return saysOwnOrAllOf(schema, (part) => part.writeOnly === true)
}

function saysOwnOrAllOf(schema, test) {
  return test(schema) || listOf(schema.allOf).some((member) => isObject(member) && test(member))
}
