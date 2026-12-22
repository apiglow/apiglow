import { listOf } from '../../openapi/model.js'
export const operationTagged = {
  id: 'operation-tagged',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    const labels = new Set(
      listOf(ctx.document.tags)
        .filter((tag) => typeof tag?.kind === 'string' && tag.kind && tag.kind !== 'nav')
        .map((tag) => tag.name),
    )
    const tagged = (entry) =>
      Array.isArray(entry.op.tags) &&
      entry.op.tags.some((tag) => typeof tag === 'string' && tag.trim() && !labels.has(tag))
    const operations = ctx.operations.filter((entry) => entry.kind === 'operation')
    if (operations.length > 1 && !operations.some(tagged)) {
      check(false, { location: 'paths', dataPath: '/paths', params: { count: operations.length } })
      return
    }
    for (const entry of operations) check(tagged(entry), { op: entry, params: { count: 1 } })
  },
}
