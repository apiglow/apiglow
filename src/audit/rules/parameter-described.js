import { isSubstantive } from '../text.js'

export const parameterDescribed = {
  id: 'parameter-described',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    const seen = new Set()
    for (const entry of ctx.operations) {
      for (const { param, dataPath } of entry.parameters) {
        if (seen.has(param)) continue
        seen.add(param)
        check(isSubstantive(param.description, { name: param.name }), {
          op: entry,
          dataPath,
          params: { name: param.name ?? '' },
        })
      }
    }
  },
}
