import { fileNameKey } from '../identifier-key.js'
import { pointer } from '../pointer.js'

export const schemaNameCollision = {
  id: 'schema-name-collision',
  category: 'consistency',
  severity: 'warning',
  run(ctx, check) {
    const schemas = ctx.document.components?.schemas
    if (!schemas || typeof schemas !== 'object' || Array.isArray(schemas)) return
    const first = new Map()
    for (const name of Object.keys(schemas)) {
      const key = fileNameKey(name)
      const other = first.get(key)
      if (other === undefined) first.set(key, name)
      const dataPath = pointer('components', 'schemas', name)
      check(other === undefined, {
        location: `components.schemas.${name}`,
        dataPath,
        params: other === undefined ? { name } : { name, other },
      })
    }
  },
}
