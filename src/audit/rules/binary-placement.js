import { mediaEssence } from '../../openapi/body-kind.js'
import { isBinarySchema, subschemas } from '../schema-keywords.js'
import { operationContents, SCHEMA_DEPTH } from '../schema-walk.js'

const JSON_MEDIA = /json/i

export const binaryPlacement = {
  id: 'binary-placement',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const placed = new Map()
    for (const entry of ctx.operations) {
      for (const { param } of entry.parameters) {
        if (param.in && typeof param.in === 'string') collect(param.schema, param.in, placed)
      }
      for (const { mediaType, content } of operationContents(entry)) {
        if (!JSON_MEDIA.test(mediaEssence(mediaType))) continue
        collect(content.schema, mediaEssence(mediaType), placed)
        collect(content.itemSchema, mediaEssence(mediaType), placed)
      }
    }
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!placed.has(schema) || !isBinarySchema(schema)) continue
      check(false, { op, location, dataPath, params: { container: placed.get(schema) } })
    }
  },
}

function collect(root, container, placed) {
  const walk = (schema, depth) => {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return
    if (depth > SCHEMA_DEPTH || placed.has(schema)) return
    placed.set(schema, container)
    for (const [sub] of subschemas(schema)) walk(sub, depth + 1)
  }
  walk(root, 0)
}
