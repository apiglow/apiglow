import { placeOf } from '../locate.js'

export const exampleExternalOnly = {
  id: 'example-external-only',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Example' || typeof node.externalValue !== 'string') continue
      const inline = ['value', 'dataValue', 'serializedValue'].some(
        (key) => node[key] !== undefined,
      )
      check(inline, { ...placeOf(ctx.operations, dataPath), dataPath: `${dataPath}/externalValue` })
    }
  },
}
