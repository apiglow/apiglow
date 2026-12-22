import { templateNames, wellFormed } from '../path-template.js'

export const pathParamInTemplate = {
  id: 'path-param-in-template',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation' || !wellFormed(entry.path)) continue
      const templates = new Set(templateNames(entry.path))
      for (const { param, dataPath } of entry.parameters) {
        if (param.in !== 'path') continue
        check(templates.has(param.name), { op: entry, dataPath, params: { name: param.name } })
      }
    }
  },
}
