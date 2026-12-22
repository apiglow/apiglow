import { listOf } from '../../openapi/model.js'
import { pointer } from '../pointer.js'
import { isSubstantive } from '../text.js'

export const tagDescribed = {
  id: 'tag-described',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    for (const [index, tag] of listOf(ctx.source?.tags).entries()) {
      if (!tag || typeof tag !== 'object' || typeof tag.name !== 'string') continue
      check(isSubstantive(tag.description, { name: tag.name }), {
        location: `tags.${index}`,
        dataPath: pointer('tags', index, 'description'),
        params: { name: tag.name },
      })
    }
  },
}
