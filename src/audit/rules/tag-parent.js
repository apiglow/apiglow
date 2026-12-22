import { listOf } from '../../openapi/model.js'
import { pointer } from '../pointer.js'

export const tagParent = {
  id: 'tag-parent',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    if (ctx.version.minor < 2) return
    const tags = listOf(ctx.source?.tags)
    const parentOf = new Map()
    for (const tag of tags) {
      if (tag && typeof tag.name === 'string' && !parentOf.has(tag.name)) {
        parentOf.set(tag.name, typeof tag.parent === 'string' ? tag.parent : undefined)
      }
    }
    for (const [index, tag] of tags.entries()) {
      if (!tag || typeof tag.parent !== 'string' || typeof tag.name !== 'string') continue
      if (parentOf.has(tag.parent) && !loops(tag.name, parentOf)) continue
      check(false, {
        location: `tags.${index}`,
        dataPath: pointer('tags', index, 'parent'),
        params: { name: tag.name, parent: tag.parent },
      })
    }
  },
}

function loops(name, parentOf) {
  let current = parentOf.get(name)
  for (let step = 0; step <= parentOf.size && current !== undefined; step += 1) {
    if (current === name) return true
    current = parentOf.get(current)
  }
  return false
}
