import { listOf } from '../../openapi/model.js'
import { pointer } from '../pointer.js'

export const tagDeclared = {
  id: 'tag-declared',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    const declared = new Set(
      listOf(ctx.document.tags)
        .filter((tag) => tag && typeof tag.name === 'string')
        .map((tag) => tag.name),
    )
    const seen = new Set()
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation') continue
      for (const [index, name] of listOf(entry.op.tags).entries()) {
        if (typeof name !== 'string' || seen.has(name)) continue
        seen.add(name)
        check(declared.has(name), {
          op: entry,
          dataPath: `${entry.pointer}${pointer('tags', index)}`,
          params: { name },
        })
      }
    }
  },
}
