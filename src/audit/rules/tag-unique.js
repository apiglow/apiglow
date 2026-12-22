import { listOf } from '../../openapi/model.js'
import { pointer } from '../pointer.js'

export const tagUnique = {
  id: 'tag-unique',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const seen = new Set()
    for (const [index, tag] of listOf(ctx.source?.tags).entries()) {
      if (!tag || typeof tag !== 'object' || typeof tag.name !== 'string') continue
      if (!seen.has(tag.name)) {
        seen.add(tag.name)
        continue
      }
      const dataPath = pointer('tags', index, 'name')
      check(false, { location: `tags.${index}`, dataPath, params: { name: tag.name } })
    }
  },
}
