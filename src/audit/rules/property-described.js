import { shareCredit } from '../constants.js'
import { abbreviate, isSubstantive } from '../text.js'
import { isObject } from '../value-check.js'

export const propertyDescribed = {
  id: 'property-described',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!isObject(schema.properties)) continue
      const properties = Object.entries(schema.properties).filter(([, property]) =>
        isObject(property),
      )
      if (!properties.length) continue
      const missing = properties
        .filter(
          ([name, property]) =>
            !isSubstantive(property.description, { name }) &&
            !isSubstantive(property.title, { name }),
        )
        .map(([name]) => name)
      check(shareCredit(missing.length, properties.length), {
        op,
        location,
        dataPath: `${dataPath}/properties`,
        params: { count: missing.length, names: abbreviate(missing) },
      })
    }
  },
}
