import { placeOf } from '../locate.js'
import { isFormMedia, isRequestBodyMedia, mediaTypeAt } from '../media-family.js'
import { pointer } from '../pointer.js'
import { nodeAt } from '../ref-pointer.js'

const MAX_DEPTH = 16

export const encodingValid = {
  id: 'encoding-valid',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'MediaType') continue
      const encoding = node.encoding
      if (!encoding || typeof encoding !== 'object' || Array.isArray(encoding)) continue
      const media = mediaTypeAt(dataPath)
      if (media === null) continue
      const applies = isFormMedia(media) && (ctx.version.minor >= 2 || isRequestBodyMedia(dataPath))
      const names = applies ? propertyNames(nodeAt(ctx.document, dataPath)?.schema) : new Set()
      if (names === null) continue
      for (const key of Object.keys(encoding)) {
        if (key.startsWith('x-') || names.has(key)) continue
        const at = `${dataPath}${pointer('encoding', key)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { mediaType: media, property: key },
        })
      }
    }
  },
}

function propertyNames(schema, depth = 0, seen = new Set()) {
  const names = new Set()
  if (!schema || typeof schema !== 'object' || seen.has(schema) || depth > MAX_DEPTH) return names
  seen.add(schema)
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false)
    return null
  if (Array.isArray(schema.oneOf) || Array.isArray(schema.anyOf) || schema.patternProperties)
    return null
  if (schema.properties && typeof schema.properties === 'object') {
    for (const name of Object.keys(schema.properties)) names.add(name)
  }
  if (Array.isArray(schema.allOf)) {
    for (const part of schema.allOf) {
      const more = propertyNames(part, depth + 1, seen)
      if (more === null) return null
      for (const name of more) names.add(name)
    }
  }
  return names
}
