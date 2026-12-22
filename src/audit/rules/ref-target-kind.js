import { placeOf } from '../locate.js'
import { objectLabel } from '../openapi-objects.js'
import { internalTarget } from '../ref-pointer.js'

export const refTargetKind = {
  id: 'ref-target-kind',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const kinds = new Map()
    for (const { type, expected, dataPath } of ctx.objects) {
      kinds.set(dataPath, type === 'Reference' ? expected : type)
    }
    const verify = (ref, expected, dataPath) => {
      const target = internalTarget(ref)
      if (target === null) return
      const actual = kinds.get(target)
      if (!actual || actual === expected) return
      const at = `${dataPath}/$ref`
      check(false, {
        ...placeOf(ctx.operations, at),
        dataPath: at,
        params: { ref, expected: objectLabel(expected), actual: objectLabel(actual) },
      })
    }
    for (const { type, expected, node, dataPath } of ctx.objects) {
      if (type === 'Reference') verify(node.$ref, expected, dataPath)
      else if (type === 'PathItem' && typeof node.$ref === 'string') {
        verify(node.$ref, 'PathItem', dataPath)
      }
    }
  },
}
