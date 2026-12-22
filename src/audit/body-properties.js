import { listOf } from '../openapi/model.js'
import { pointer } from './pointer.js'
import { isObject } from './value-check.js'
import { SCHEMA_DEPTH } from './schema-walk.js'

export function sentProperties(schema, dataPath) {
  const found = new Map()
  const visit = (node, path, depth, stack) => {
    if (!isObject(node) || depth > SCHEMA_DEPTH || stack.has(node)) return
    stack.add(node)
    if (isObject(node.properties)) {
      for (const [name, sub] of Object.entries(node.properties)) {
        if (found.has(name) || sub?.readOnly === true) continue
        found.set(name, { name, schema: sub, dataPath: `${path}${pointer('properties', name)}` })
      }
    }
    for (const [index, member] of listOf(node.allOf).entries()) {
      visit(member, `${path}${pointer('allOf', index)}`, depth + 1, stack)
    }
    stack.delete(node)
  }
  visit(schema, dataPath, 0, new Set())
  return [...found.values()]
}
