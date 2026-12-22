import { pointer } from '../pointer.js'

export const requiredWithDefault = {
  id: 'required-with-default',
  category: 'correctness',
  severity: 'info',
  run(ctx, check) {
    const seen = new Set()
    for (const entry of ctx.operations) {
      for (const { param, dataPath } of entry.parameters) {
        if (!param || typeof param !== 'object' || seen.has(param)) continue
        seen.add(param)
        if (param.required !== true) continue
        check(param.schema?.default === undefined, {
          op: entry,
          dataPath,
          params: { name: param.name ?? '' },
        })
      }
    }
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!Array.isArray(schema.required) || !schema.properties) continue
      for (const name of schema.required) {
        const property = schema.properties[name]
        if (!property || typeof property !== 'object') continue
        check(property.default === undefined, {
          op,
          location,
          dataPath: `${dataPath}${pointer('properties', name)}`,
          params: { name },
        })
      }
    }
  },
}
