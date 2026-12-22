import { mediaEssence } from '../../openapi/body-kind.js'
import { canHaveBody } from '../../openapi/methods.js'
import { operationContents } from '../schema-walk.js'

const FORMS = new Set(['multipart/form-data', 'application/x-www-form-urlencoded'])

export const multipartSchemaObject = {
  id: 'multipart-schema-object',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      for (const { kind, mediaType, content, dataPath } of operationContents(entry)) {
        if (kind !== 'request' || !FORMS.has(mediaEssence(mediaType))) continue
        if (!canHaveBody(entry.method)) continue
        if (namesFields(content.schema)) continue
        check(false, {
          op: entry,
          dataPath: content.schema === undefined ? dataPath : `${dataPath}/schema`,
          params: { mediaType: mediaEssence(mediaType) },
        })
      }
    }
  },
}

function namesFields(schema) {
  if (!schema || typeof schema !== 'object') return false
  if (['allOf', 'oneOf', 'anyOf'].some((keyword) => Array.isArray(schema[keyword]))) return true
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  if (schema.type !== undefined && !types.includes('object')) return false
  const properties = schema.properties
  return Boolean(properties && typeof properties === 'object' && Object.keys(properties).length)
}
