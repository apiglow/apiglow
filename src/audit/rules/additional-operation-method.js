import { isToken } from '../http-token.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const FIXED = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'query',
])

export const additionalOperationMethod = {
  id: 'additional-operation-method',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'PathItem') continue
      const map = node.additionalOperations
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue
      for (const method of Object.keys(map)) {
        if (method.startsWith('x-')) continue
        if (isToken(method) && !FIXED.has(method.toLowerCase())) continue
        const at = `${dataPath}${pointer('additionalOperations', method)}`
        check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { method } })
      }
    }
  },
}
