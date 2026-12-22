import { listOf } from '../../openapi/model.js'
import { pointer } from '../pointer.js'

export const tagUnused = {
  id: 'tag-unused',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    const tags = listOf(ctx.source?.tags)
    const parentOf = new Map()
    for (const tag of tags) {
      if (tag && typeof tag.name === 'string' && !parentOf.has(tag.name)) {
        parentOf.set(tag.name, typeof tag.parent === 'string' ? tag.parent : undefined)
      }
    }
    const carried = new Set()
    for (const entry of ctx.operations) {
      for (const name of listOf(entry.op.tags)) {
        let current = typeof name === 'string' ? name : undefined
        for (let step = 0; current !== undefined && step <= parentOf.size; step += 1) {
          if (carried.has(current)) break
          carried.add(current)
          current = parentOf.get(current)
        }
      }
    }
    for (const [index, tag] of tags.entries()) {
      if (!tag || typeof tag !== 'object' || typeof tag.name !== 'string') continue
      check(carried.has(tag.name), {
        location: `tags.${index}`,
        dataPath: pointer('tags', index),
        params: { name: tag.name },
      })
    }
  },
}
