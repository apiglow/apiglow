import { placeOf } from '../locate.js'
import { objectLabel } from '../openapi-objects.js'

export const parameterSchemaOrContent = {
  id: 'parameter-schema-or-content',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Parameter' && type !== 'Header') continue
      const hasSchema = node.schema !== undefined
      const hasContent = node.content !== undefined
      const content = node.content
      const entries =
        content && typeof content === 'object' && !Array.isArray(content)
          ? Object.keys(content).length
          : 1
      if (hasSchema !== hasContent && (!hasContent || entries === 1)) continue
      check(false, {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: { object: objectLabel(type) },
      })
    }
  },
}
