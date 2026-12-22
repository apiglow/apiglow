import { isSubstantive } from '../text.js'

export const operationDescribed = {
  id: 'operation-described',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      check(isSubstantive(entry.op.summary) || isSubstantive(entry.op.description), { op: entry })
    }
  },
}
