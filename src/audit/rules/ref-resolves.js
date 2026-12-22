import { placeOf } from '../locate.js'
import { internalTarget, nodeAt } from '../ref-pointer.js'

export const refResolves = {
  id: 'ref-resolves',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Reference' && !(type === 'PathItem' && typeof node.$ref === 'string')) continue
      const resolved = nodeAt(ctx.document, dataPath)
      if (!resolved || typeof resolved !== 'object' || resolved.$ref !== node.$ref) continue
      // The target exists but is itself a broken `$ref`: the break is reported there.
      const target = internalTarget(node.$ref)
      if (target !== null && nodeAt(ctx.source, target) !== undefined) continue
      const at = `${dataPath}/$ref`
      check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { ref: node.$ref } })
    }
  },
}
