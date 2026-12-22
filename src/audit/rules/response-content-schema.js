import { componentNames, placeOf } from '../locate.js'
import { isStructuredMedia } from '../payload-media.js'
import { pointer } from '../pointer.js'
import { forbidsContent } from '../response-sites.js'
import { isObject } from '../value-check.js'

export const responseContentSchema = {
  id: 'response-content-schema',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    const components = componentNames(ctx.document, 'responses')
    const done = new Set()
    for (const entry of ctx.operations) {
      const responses = entry.op.responses
      if (!isObject(responses)) continue
      for (const [status, response] of Object.entries(responses)) {
        if (!isObject(response) || !isObject(response.content) || done.has(response)) continue
        if (forbidsContent(status, entry.method)) continue
        const name = components.get(response)
        if (name !== undefined) done.add(response)
        const base =
          name === undefined
            ? `${entry.pointer}${pointer('responses', status)}`
            : pointer('components', 'responses', name)
        for (const [mediaType, media] of Object.entries(response.content)) {
          if (!isStructuredMedia(mediaType) || !isObject(media)) continue
          const dataPath = `${base}${pointer('content', mediaType)}`
          const place = name === undefined ? { op: entry } : placeOf(ctx.operations, dataPath)
          check(media.schema !== undefined || media.itemSchema !== undefined, {
            ...place,
            dataPath,
            params: { status, mediaType },
          })
        }
      }
    }
  },
}
