export const documentHasOperations = {
  id: 'document-has-operations',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    check(
      ctx.operations.some((entry) => entry.kind === 'operation' || entry.kind === 'webhook'),
      { location: 'paths', dataPath: '/paths' },
    )
  },
}
