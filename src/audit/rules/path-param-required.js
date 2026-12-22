export const pathParamRequired = {
  id: 'path-param-required',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      for (const { param, dataPath } of entry.parameters) {
        if (param.in !== 'path') continue
        check(param.required === true, { op: entry, dataPath, params: { name: param.name } })
      }
    }
  },
}
