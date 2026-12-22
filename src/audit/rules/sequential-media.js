import { placeOf } from '../locate.js'
import { mediaTypeAt } from '../media-family.js'
import { pointer } from '../pointer.js'
import { nodeAt } from '../ref-pointer.js'

const DOCUMENT_TYPES =
  /^(application\/json|application\/[^/]*\+json|application\/xml|text\/xml|application\/[^/]*\+xml|application\/x-www-form-urlencoded)$/

export const sequentialMedia = {
  id: 'sequential-media',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    if (ctx.version.minor < 2) return
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'MediaType') continue
      const media = mediaTypeAt(dataPath)
      const report = (field) => {
        const at = `${dataPath}${pointer(field)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { field, mediaType: media ?? '' },
        })
      }
      if (node.itemSchema !== undefined && media && DOCUMENT_TYPES.test(media)) report('itemSchema')
      const positional = ['prefixEncoding', 'itemEncoding'].filter(
        (field) => node[field] !== undefined,
      )
      if (!positional.length) continue
      const resolved = nodeAt(ctx.document, dataPath) ?? node
      const arraySchema = isArraySchema(resolved.schema)
      for (const field of positional) {
        const misplaced =
          (media && !media.startsWith('multipart/')) ||
          node.encoding !== undefined ||
          (resolved.itemSchema === undefined && !arraySchema)
        if (misplaced) report(field)
      }
    }
  },
}

function isArraySchema(schema) {
  if (!schema || typeof schema !== 'object') return false
  return (
    schema.type === 'array' ||
    (Array.isArray(schema.type) && schema.type.includes('array')) ||
    schema.items !== undefined ||
    schema.prefixItems !== undefined
  )
}
