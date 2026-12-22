import { isSelfDescribingMedia } from '../payload-media.js'
import { pointer } from '../pointer.js'
import { hasText } from '../text.js'

export const responseSubstance = {
  id: 'response-substance',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      for (const [status, response] of Object.entries(entry.op.responses ?? {})) {
        if (!response || typeof response !== 'object') continue
        const content =
          response.content && typeof response.content === 'object' ? response.content : {}
        const hasContent = Object.entries(content).some(([mediaType, media]) =>
          saysSomething(mediaType, media),
        )
        const described = [response.description, response.summary].some(hasText)
        check(hasContent || described, {
          op: entry,
          dataPath: `${entry.pointer}${pointer('responses', status)}`,
          params: { status },
        })
      }
    }
  },
}

function saysSomething(mediaType, media) {
  if (isSelfDescribingMedia(mediaType)) return true
  if (!media || typeof media !== 'object') return false
  if (media.schema !== undefined || media.itemSchema !== undefined) return true
  if (media.example !== undefined) return true
  return Boolean(
    media.examples && typeof media.examples === 'object' && Object.keys(media.examples).length,
  )
}
