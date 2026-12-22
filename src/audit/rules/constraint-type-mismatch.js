import { pointer } from '../pointer.js'
import { APPLIES_TO, declaredTypes } from '../schema-keywords.js'
import { validateValue } from '../value-validate.js'

export const constraintTypeMismatch = {
  id: 'constraint-type-mismatch',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (ctx.version.minor === 0 && nullableIgnored(schema)) {
        check(false, {
          op,
          location,
          dataPath: `${dataPath}/nullable`,
          params: { keyword: 'nullable' },
        })
      }
      const types = declaredTypes(schema)
      if (!types?.length) continue
      for (const [keyword, applies] of Object.entries(APPLIES_TO)) {
        if (schema[keyword] === undefined) continue
        if (keyword === 'required' && !Array.isArray(schema.required)) continue
        if (types.some((type) => applies.includes(type))) continue
        check(false, {
          op,
          location,
          dataPath: `${dataPath}${pointer(keyword)}`,
          params: { keyword },
        })
      }
    }
  },
}

function nullableIgnored(schema) {
  if (schema.nullable !== true || schema.type !== undefined) return false
  const { nullable: _, ...rest } = schema
  return Boolean(validateValue(null, rest).failure)
}
