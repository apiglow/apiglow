import { identifierKey } from '../identifier-key.js'
import { pointer } from '../pointer.js'

export const propertyNameCollision = {
  id: 'property-name-collision',
  category: 'consistency',
  severity: 'warning',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const properties = schema.properties
      if (!properties || typeof properties !== 'object' || Array.isArray(properties)) continue
      const names = Object.keys(properties)
      if (names.length < 2) continue
      const first = new Map()
      let collisions = 0
      for (const name of names) {
        const key = identifierKey(name)
        const other = first.get(key)
        if (other === undefined) {
          first.set(key, name)
          continue
        }
        collisions += 1
        check(false, {
          op,
          location,
          dataPath: `${dataPath}${pointer('properties', name)}`,
          params: { name, other },
        })
      }
      if (!collisions) check(true, { op, location, dataPath })
    }
  },
}
