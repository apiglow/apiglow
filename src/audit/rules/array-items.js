export const arrayItems = {
  id: 'array-items',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const isArray =
        schema.type === 'array' || (Array.isArray(schema.type) && schema.type.includes('array'))
      if (!isArray) continue
      if (
        schema.items !== undefined ||
        schema.prefixItems !== undefined ||
        schema.contains !== undefined
      )
        continue
      check(false, { op, location, dataPath })
    }
  },
}
