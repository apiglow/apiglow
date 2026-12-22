import { checkNaming } from '../casing.js'

const NAMED_LOCATIONS = new Set(['query', 'path'])

export const parameterNaming = {
  id: 'parameter-naming',
  category: 'consistency',
  severity: 'info',
  run(ctx, check) {
    const entries = []
    for (const entry of ctx.operations) {
      for (const { param, dataPath } of entry.parameters) {
        if (!NAMED_LOCATIONS.has(param.in) || typeof param.name !== 'string') continue
        entries.push({ name: param.name, target: { op: entry, dataPath } })
      }
    }
    checkNaming(check, entries)
  },
}
