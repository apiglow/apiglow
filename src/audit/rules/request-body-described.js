import { canHaveBody } from '../../openapi/methods.js'
import { isSubstantive } from '../text.js'

export const requestBodyDescribed = {
  id: 'request-body-described',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    const seen = new Set()
    for (const entry of ctx.operations) {
      const body = entry.op.requestBody
      if (!body || typeof body !== 'object' || seen.has(body) || !canHaveBody(entry.method))
        continue
      seen.add(body)
      check(isSubstantive(body.description), {
        op: entry,
        dataPath: `${entry.pointer}/requestBody`,
      })
    }
  },
}
