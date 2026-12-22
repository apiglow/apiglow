import { placeOf } from '../locate.js'
import { inVersion, OBJECTS, objectLabel, PATTERNED } from '../openapi-objects.js'
import { pointer } from '../pointer.js'

export const unknownField = {
  id: 'unknown-field',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const minor = ctx.version.minor
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Schema' || type === 'Reference' || PATTERNED.has(type)) continue
      const fields = OBJECTS[type]
      for (const key of Object.keys(node)) {
        if (key.startsWith('x-')) continue
        const field = Object.hasOwn(fields, key) ? fields[key] : undefined
        if (field && (inVersion(field, minor) || (field.since ?? 0) > minor)) continue
        if (type === 'Header' && (key === 'name' || key === 'in')) continue
        if (type === 'OpenAPI' && key === 'swagger') continue
        const at = `${dataPath}${pointer(key)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { field: key, object: objectLabel(type), declared: ctx.version.raw },
        })
      }
    }
  },
}
