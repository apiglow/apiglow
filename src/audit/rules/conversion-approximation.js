import { operationContents } from '../schema-walk.js'

const MARKER = 'x-original-collection-format'

export const conversionApproximation = {
  id: 'conversion-approximation',
  category: 'correctness',
  severity: 'info',
  run(ctx, check) {
    const from = ctx.document['x-converted-from']
    if (typeof from !== 'string' || !from) return
    const report = (target, construct) =>
      check(construct === undefined, { ...target, params: { from, construct: String(construct) } })

    for (const entry of ctx.operations) {
      for (const { param, dataPath } of entry.parameters) {
        report({ op: entry, dataPath }, param[MARKER])
      }
      for (const { content, dataPath } of operationContents(entry)) {
        for (const [property, encoding] of Object.entries(content.encoding ?? {})) {
          if (!encoding || typeof encoding !== 'object') continue
          report({ op: entry, dataPath: `${dataPath}/encoding/${property}` }, encoding[MARKER])
        }
      }
    }
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      report({ op, location, dataPath }, schema[MARKER])
    }
  },
}
