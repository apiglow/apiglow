import { isToken } from '../http-token.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

export const headerNameToken = {
  id: 'header-name-token',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const report = (at, name) =>
      check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { name } })
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Parameter') {
        if (node.in === 'header' && typeof node.name === 'string' && !isToken(node.name)) {
          report(`${dataPath}/name`, node.name)
        }
      } else if (type === 'Response' || type === 'Encoding') {
        const headers = node.headers
        if (!headers || typeof headers !== 'object' || Array.isArray(headers)) continue
        for (const name of Object.keys(headers)) {
          if (!isToken(name)) report(`${dataPath}${pointer('headers', name)}`, name)
        }
      }
    }
  },
}
