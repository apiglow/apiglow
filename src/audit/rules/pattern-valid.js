import { pointer } from '../pointer.js'
import { compilePattern } from '../schema-keywords.js'

export const patternValid = {
  id: 'pattern-valid',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (typeof schema.pattern === 'string' && !compilePattern(schema.pattern)) {
        check(false, {
          op,
          location,
          dataPath: `${dataPath}/pattern`,
          params: { pattern: schema.pattern },
        })
      }
      const keys = schema.patternProperties
      if (!keys || typeof keys !== 'object' || Array.isArray(keys)) continue
      for (const pattern of Object.keys(keys)) {
        if (compilePattern(pattern)) continue
        check(false, {
          op,
          location,
          dataPath: `${dataPath}${pointer('patternProperties', pattern)}`,
          params: { pattern },
        })
      }
    }
  },
}
