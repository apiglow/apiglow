import { placeOf } from '../locate.js'
import { nodeAt } from '../ref-pointer.js'

export const parametersUnique = {
  id: 'parameters-unique',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'PathItem' && type !== 'Operation') continue
      if (typeof node.$ref === 'string') continue
      const list = nodeAt(ctx.document, `${dataPath}/parameters`)
      if (!Array.isArray(list)) continue
      const seen = new Set()
      for (const [index, param] of list.entries()) {
        if (!param || typeof param !== 'object') continue
        if (typeof param.name !== 'string' || typeof param.in !== 'string') continue
        const name = param.in === 'header' ? param.name.toLowerCase() : param.name
        const key = `${param.in}\n${name}`
        if (!seen.has(key)) {
          seen.add(key)
          continue
        }
        const at = `${dataPath}/parameters/${index}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { name: param.name, in: param.in },
        })
      }
    }
  },
}
