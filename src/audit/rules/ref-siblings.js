import { placeOf } from '../locate.js'
import { objectLabel } from '../openapi-objects.js'
import { pointer } from '../pointer.js'

const OVERRIDES = new Set(['summary', 'description'])

export const refSiblings = {
  id: 'ref-siblings',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const { minor, raw } = ctx.version
    for (const { type, expected, node, dataPath } of ctx.objects) {
      if (type !== 'Reference') continue
      if (minor >= 1 && expected === 'Schema') continue
      for (const key of Object.keys(node)) {
        if (key === '$ref' || key.startsWith('x-')) continue
        if (minor >= 1 && OVERRIDES.has(key)) continue
        const at = `${dataPath}${pointer(key)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { sibling: key, object: objectLabel(expected), declared: raw },
        })
      }
    }
  },
}
