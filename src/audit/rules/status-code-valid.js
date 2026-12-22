import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const STATUS = /^(default|[1-5]\d\d|[1-5]XX)$/

export const statusCodeValid = {
  id: 'status-code-valid',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Responses') continue
      for (const status of Object.keys(node)) {
        if (status.startsWith('x-') || STATUS.test(status)) continue
        const at = `${dataPath}${pointer(status)}`
        check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { status } })
      }
    }
  },
}
