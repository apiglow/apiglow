import { pointer } from '../pointer.js'

const SEVERITY = new Map([
  ['get', 'warning'],
  ['head', 'warning'],
  ['delete', 'info'],
  ['trace', 'error'],
])

export const requestBodyMethod = {
  id: 'request-body-method',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      const severity = SEVERITY.get(entry.method)
      if (!severity) continue
      const body = entry.op.requestBody
      check(!body || typeof body !== 'object' || Array.isArray(body), {
        op: entry,
        dataPath: `${entry.pointer}${pointer('requestBody')}`,
        params: { method: entry.method.toUpperCase() },
        severity,
      })
    }
  },
}
