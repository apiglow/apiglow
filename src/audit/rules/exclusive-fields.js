import { placeOf } from '../locate.js'
import { objectLabel } from '../openapi-objects.js'
import { pointer } from '../pointer.js'

const PAIRS = {
  Parameter: [['example', 'examples']],
  Header: [['example', 'examples']],
  MediaType: [['example', 'examples']],
  Example: [
    ['value', 'externalValue'],
    ['dataValue', 'value', 2],
    ['serializedValue', 'value', 2],
    ['serializedValue', 'externalValue', 2],
  ],
  Link: [['operationRef', 'operationId']],
  License: [['identifier', 'url', 1]],
}

export const exclusiveFields = {
  id: 'exclusive-fields',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const minor = ctx.version.minor
    for (const { type, node, dataPath } of ctx.objects) {
      for (const [first, second, since = 0] of PAIRS[type] ?? []) {
        if (minor < since || node[first] === undefined || node[second] === undefined) continue
        const at = `${dataPath}${pointer(second)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { first, second, object: objectLabel(type) },
        })
      }
    }
  },
}
