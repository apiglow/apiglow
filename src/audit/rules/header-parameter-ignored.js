import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const IGNORED_PARAMETERS = new Set(['accept', 'content-type', 'authorization'])

export const headerParameterIgnored = {
  id: 'header-parameter-ignored',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const report = (at, name) =>
      check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { name } })
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Parameter') {
        if (node.in !== 'header' || typeof node.name !== 'string') continue
        if (IGNORED_PARAMETERS.has(node.name.toLowerCase())) report(dataPath, node.name)
      } else if (type === 'Response' || type === 'Encoding') {
        const headers = node.headers
        if (!headers || typeof headers !== 'object' || Array.isArray(headers)) continue
        for (const name of Object.keys(headers)) {
          if (name.toLowerCase() === 'content-type')
            report(`${dataPath}${pointer('headers', name)}`, name)
        }
      }
    }
  },
}
