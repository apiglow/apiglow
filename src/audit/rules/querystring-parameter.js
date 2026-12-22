import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const SCHEMA_FIELDS = ['schema', 'explode', 'allowReserved']

export const querystringParameter = {
  id: 'querystring-parameter',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    if (ctx.version.minor < 2) return
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Parameter' || node.in !== 'querystring') continue
      for (const field of SCHEMA_FIELDS) {
        if (node[field] === undefined) continue
        const at = `${dataPath}${pointer(field)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { name: String(node.name), conflict: field },
        })
      }
    }
    for (const entry of ctx.operations) {
      const querystrings = entry.parameters.filter(({ param }) => param.in === 'querystring')
      if (!querystrings.length) continue
      const [first, ...others] = querystrings
      for (const { param, dataPath } of others) {
        check(false, {
          op: entry,
          dataPath,
          params: { name: String(param.name), conflict: String(first.param.name) },
        })
      }
      const query = entry.parameters.find(({ param }) => param.in === 'query')
      if (query) {
        check(false, {
          op: entry,
          dataPath: first.dataPath,
          params: { name: String(first.param.name), conflict: String(query.param.name) },
        })
      }
    }
  },
}
