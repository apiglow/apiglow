import { identifierKey } from '../identifier-key.js'

export const operationIdCollision = {
  id: 'operation-id-collision',
  category: 'consistency',
  severity: 'warning',
  run(ctx, check) {
    const spellings = new Map()
    for (const entry of ctx.operations) {
      const id = entry.op.operationId
      if (typeof id !== 'string' || !id.trim()) continue
      const key = identifierKey(id)
      const earlier = spellings.get(key) ?? []
      const other = earlier.find((spelling) => spelling !== id)
      if (!earlier.includes(id)) spellings.set(key, [...earlier, id])
      check(other === undefined, {
        op: entry,
        dataPath: `${entry.pointer}/operationId`,
        params: other === undefined ? { operationId: id } : { operationId: id, other },
      })
    }
  },
}
