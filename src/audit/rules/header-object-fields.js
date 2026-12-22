import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const FORBIDDEN = ['name', 'in']

export const headerObjectFields = {
  id: 'header-object-fields',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Header') continue
      for (const field of FORBIDDEN) {
        if (node[field] === undefined) continue
        const at = `${dataPath}${pointer(field)}`
        check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { field } })
      }
    }
  },
}
