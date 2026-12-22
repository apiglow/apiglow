import { hasText, isSubstantive } from '../text.js'

export const operationSummaryPresent = {
  id: 'operation-summary-present',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      if (entry.kind === 'callback') continue
      const { summary, description } = entry.op
      if (!isSubstantive(description)) continue
      check(isSubstantive(summary), {
        op: entry,
        dataPath: `${entry.pointer}/summary`,
        params: { label: hasText(summary) ? summary : entry.path },
      })
    }
  },
}
