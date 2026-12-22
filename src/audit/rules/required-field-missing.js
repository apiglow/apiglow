import { placeOf } from '../locate.js'
import { inVersion, isRequired, OBJECTS, objectLabel, PATTERNED } from '../openapi-objects.js'

const BY_SCHEME_TYPE = {
  apiKey: ['name', 'in'],
  http: ['scheme'],
  oauth2: ['flows'],
  openIdConnect: ['openIdConnectUrl'],
}

export const requiredFieldMissing = {
  id: 'required-field-missing',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const minor = ctx.version.minor
    const report = (type, dataPath, field) =>
      check(false, {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: { field, object: objectLabel(type) },
      })
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Schema' || type === 'Reference' || PATTERNED.has(type)) continue
      for (const [key, field] of Object.entries(OBJECTS[type])) {
        if (!isRequired(field, minor) || !inVersion(field, minor) || key in node) continue
        if (type === 'Response' && key === 'description' && !node.content) continue
        if (type === 'OpenAPI' && key === 'openapi' && node.swagger != null) continue
        report(type, dataPath, key)
      }
      if (type === 'SecurityScheme') {
        for (const key of BY_SCHEME_TYPE[node.type] ?? []) {
          if (!(key in node)) report(type, dataPath, key)
        }
      }
      if (type === 'OpenAPI' && minor >= 1 && !node.paths && !node.components && !node.webhooks) {
        report(type, dataPath, 'paths')
      }
    }
  },
}
