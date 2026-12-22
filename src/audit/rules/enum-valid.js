import { pointer } from '../pointer.js'
import { checkValueType, describeValue, isObject } from '../value-check.js'

export const enumValid = {
  id: 'enum-valid',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (schema.enum === undefined || schema.enum === null) continue
      const at = `${dataPath}/enum`
      const report = (path, detail) =>
        check(false, { op, location, dataPath: path, params: { detail } })
      if (!Array.isArray(schema.enum) || !schema.enum.length) {
        report(at, describeValue(schema.enum))
        continue
      }
      const seen = new Set()
      for (const [index, value] of schema.enum.entries()) {
        const path = `${at}${pointer(index)}`
        const key = canonical(value)
        if (key !== null && seen.has(key)) {
          report(path, `${describeValue(value)} ×2`)
          continue
        }
        seen.add(key)
        if (checkValueType(value, schema) === false) {
          report(path, `${describeValue(value)} ≠ type: ${typeLabel(schema)}`)
        }
      }
    }
  },
}

function canonical(value) {
  try {
    return JSON.stringify(value, (_, member) =>
      isObject(member)
        ? Object.fromEntries(
            Object.entries(member).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          )
        : member,
    )
  } catch {
    return null
  }
}

function typeLabel(schema) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  return types.join(' | ')
}
