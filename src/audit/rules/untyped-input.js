import { toolOperations } from '../tool-inputs.js'
import { inputPayloads, judgeUntyped } from '../untyped.js'

export const untypedInput = {
  id: 'untyped-input',
  category: 'agent',
  severity: 'warning',
  run(ctx, check) {
    judgeUntyped(
      ctx,
      toolOperations(ctx).flatMap((entry) => [...inputPayloads(entry)]),
      check,
    )
  },
}
