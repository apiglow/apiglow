import { pointer } from '../pointer.js'

const SAFE_METHODS = new Set(['get', 'head', 'options', 'trace', 'query'])

export const errorResponsesDocumented = {
  id: 'error-responses-documented',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation' || SAFE_METHODS.has(entry.method)) continue
      const statuses = Object.keys(entry.op.responses ?? {})
      const documented = statuses.some((status) => /^4/.test(status) || status === 'default')
      check(documented, { op: entry, dataPath: `${entry.pointer}${pointer('responses')}` })
    }
  },
}
