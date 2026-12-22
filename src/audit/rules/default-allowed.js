import { describeValue } from '../value-check.js'
import { sideOf, validateValue } from '../value-validate.js'

export const defaultAllowed = {
  id: 'default-allowed',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (schema.default === undefined) continue
      const target = { op, location, dataPath: `${dataPath}/default` }
      const { checked, failure } = validateValue(schema.default, schema, { side: sideOf(target) })
      if (!checked) continue
      check(!failure, {
        ...target,
        severity: failure?.severity,
        params: {
          value: describeValue(schema.default),
          keyword: failure?.keyword,
          at: failure?.at,
        },
      })
    }
  },
}
