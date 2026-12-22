import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const RESERVED = /^x-(oai|oas)-/

export const extensionReservedPrefix = {
  id: 'extension-reserved-prefix',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    if (ctx.version.minor < 1) return
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Reference') continue
      for (const field of Object.keys(node)) {
        if (!RESERVED.test(field)) continue
        const at = `${dataPath}${pointer(field)}`
        check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { field } })
      }
    }
  },
}
