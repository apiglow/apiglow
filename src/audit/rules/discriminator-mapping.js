import { listOf } from '../../openapi/model.js'
// Must resolve targets like `buildDiscriminator` (src/openapi/model.js): one it resolves must
// never be flagged here.

import { escapePointerToken, unescapePointerToken } from '../../scenarios/pointer.js'

export const discriminatorMapping = {
  id: 'discriminator-mapping',
  category: 'correctness',
  severity: 'info',
  run(ctx, check) {
    const schemas = Object.entries(ctx.document.components?.schemas ?? {}).filter(
      ([, schema]) => schema && typeof schema === 'object',
    )
    const names = new Map(schemas.map(([name, schema]) => [schema, name]))
    const children = new Map()
    for (const [name, schema] of schemas) {
      for (const part of listOf(schema.allOf)) {
        if (!part || typeof part !== 'object') continue
        if (!children.has(part)) children.set(part, new Set())
        children.get(part).add(name)
      }
    }

    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const mapping = schema.discriminator?.mapping
      if (!mapping || typeof mapping !== 'object') continue
      const variants = [...listOf(schema.oneOf), ...listOf(schema.anyOf)]
      const known = variants.length
        ? new Set(variants.map((variant) => names.get(variant)).filter(Boolean))
        : (children.get(schema) ?? new Set())
      for (const [key, target] of Object.entries(mapping)) {
        check(known.has(targetName(target)), {
          op,
          location,
          dataPath: `${dataPath}/discriminator/mapping/${escapePointerToken(key)}`,
          params: { key, target: String(target) },
        })
      }
    }
  },
}

function targetName(target) {
  if (typeof target !== 'string' || !target) return null
  return unescapePointerToken(target.split('/').pop())
}
