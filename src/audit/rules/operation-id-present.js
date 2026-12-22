export const operationIdPresent = {
  id: 'operation-id-present',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      if (entry.kind === 'callback') continue
      const id = entry.op.operationId
      check(typeof id === 'string' && Boolean(id.trim()), {
        op: entry,
        params: { fallbackId: entry.key },
      })
    }
  },
}
