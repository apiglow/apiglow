import { placeOf } from '../locate.js'
import { inVersion, OBJECTS, objectLabel, PATTERNED } from '../openapi-objects.js'
import { pointer } from '../pointer.js'
import { isAbsoluteUri, isEmail, isUriReference } from '../uri.js'

export const uriForm = {
  id: 'uri-form',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const minor = ctx.version.minor
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Schema' || type === 'Reference' || PATTERNED.has(type)) continue
      for (const [key, field] of Object.entries(OBJECTS[type])) {
        const value = node[key]
        if (typeof value !== 'string' || !inVersion(field, minor)) continue
        if (type === 'OpenAPI' && key === '$self') continue
        const valid =
          type === 'Contact' && key === 'email'
            ? isEmail(value)
            : !field.url
              ? true
              : type === 'XML' && key === 'namespace'
                ? isAbsoluteUri(value)
                : isUriReference(value)
        if (valid) continue
        const at = `${dataPath}${pointer(key)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { field: key, object: objectLabel(type), value },
        })
      }
    }
  },
}
