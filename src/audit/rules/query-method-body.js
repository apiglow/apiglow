import { pointer } from '../pointer.js'
import { isObject } from '../value-check.js'

export const queryMethodBody = {
  id: 'query-method-body',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    if (ctx.version.major !== 3 || ctx.version.minor < 2) return
    for (const entry of ctx.operations) {
      if (entry.method !== 'query') continue
      const body = entry.op.requestBody
      const declared = isObject(body)
      const content = declared ? body.content : undefined
      check(isObject(content) && Object.keys(content).length > 0, {
        op: entry,
        dataPath: `${entry.pointer}${declared ? pointer('requestBody') : ''}`,
      })
    }
  },
}
