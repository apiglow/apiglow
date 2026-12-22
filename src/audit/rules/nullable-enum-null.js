export const nullableEnumNull = {
  id: 'nullable-enum-null',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!Array.isArray(schema.enum) || !schema.enum.length || schema.enum.includes(null)) continue
      const declared = nullSpelling(schema, ctx.version.minor)
      if (!declared) continue
      check(false, { op, location, dataPath: `${dataPath}/enum`, params: { declared } })
    }
  },
}

function nullSpelling(schema, minor) {
  if (minor === 0 && schema.nullable === true && schema.type !== undefined) return 'nullable: true'
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    return `type: [${schema.type.map((type) => JSON.stringify(type)).join(', ')}]`
  }
  return null
}
