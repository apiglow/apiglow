const SUCCESS = /^([23]\d\d|[23]XX)$/

export const responsesSuccess = {
  id: 'responses-success',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation') continue
      const responses = entry.op.responses
      if (!responses || typeof responses !== 'object' || Array.isArray(responses)) continue
      const success = Object.keys(responses).some((key) => key === 'default' || SUCCESS.test(key))
      if (success) continue
      check(false, { op: entry, dataPath: `${entry.pointer}/responses` })
    }
  },
}
