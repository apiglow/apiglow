export const securitySchemeDeclared = {
  id: 'security-scheme-declared',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const declared = new Set(Object.keys(ctx.document.components?.securitySchemes ?? {}))
    for (const name of requirementNames(ctx.document.security)) {
      check(declared.has(name), {
        location: 'security',
        dataPath: '/security',
        params: { name },
      })
    }
    for (const entry of ctx.operations) {
      for (const name of requirementNames(entry.op.security)) {
        check(declared.has(name), {
          op: entry,
          dataPath: `${entry.pointer}/security`,
          params: { name },
        })
      }
    }
  },
}

function* requirementNames(security) {
  for (const requirement of Array.isArray(security) ? security : []) {
    if (!requirement || typeof requirement !== 'object') continue
    yield* Object.keys(requirement)
  }
}
