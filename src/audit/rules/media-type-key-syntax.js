import { TOKEN_PATTERN } from '../http-token.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const QUOTED = '"(?:[^"\\\\]|\\\\.)*"'
const MEDIA_RANGE = new RegExp(
  `^${TOKEN_PATTERN}/${TOKEN_PATTERN}(?:[ \\t]*;[ \\t]*(?:${TOKEN_PATTERN}=(?:${TOKEN_PATTERN}|${QUOTED}))?)*$`,
)

const HOLDERS = new Set(['Parameter', 'Header', 'RequestBody', 'Response'])

export const mediaTypeKeySyntax = {
  id: 'media-type-key-syntax',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (!HOLDERS.has(type)) continue
      const content = node.content
      if (!content || typeof content !== 'object' || Array.isArray(content)) continue
      for (const mediaType of Object.keys(content)) {
        if (MEDIA_RANGE.test(mediaType)) continue
        const at = `${dataPath}${pointer('content', mediaType)}`
        check(false, { ...placeOf(ctx.operations, at), dataPath: at, params: { mediaType } })
      }
    }
  },
}
