export const readonlyWriteonly = {
  id: 'readonly-writeonly',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (schema.readOnly !== true || schema.writeOnly !== true) continue
      check(false, { op, location, dataPath })
    }
  },
}
