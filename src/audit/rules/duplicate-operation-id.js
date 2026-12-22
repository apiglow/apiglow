export const duplicateOperationId = {
  id: 'duplicate-operation-id',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const counts = new Map()
    for (const entry of ctx.operations) {
      const id = operationId(entry)
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    for (const entry of ctx.operations) {
      const id = operationId(entry)
      if (!id) continue
      check(counts.get(id) === 1, {
        op: entry,
        dataPath: `${entry.pointer}/operationId`,
        params: { operationId: id },
      })
    }
  },
}

function operationId(entry) {
  const id = entry.op.operationId
  return typeof id === 'string' && id.trim() ? id : null
}
