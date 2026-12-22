import { placeOf } from '../locate.js'
import { unescapePointerToken } from '../../scenarios/pointer.js'

export const apikeyInQuery = {
  id: 'apikey-in-query',
  category: 'security',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'SecurityScheme' || node.type !== 'apiKey') continue
      const inQuery = node.in === 'query'
      check(!inQuery, {
        ...placeOf(ctx.operations, dataPath),
        dataPath: inQuery ? `${dataPath}/in` : dataPath,
        params: {
          name:
            typeof node.name === 'string' && node.name
              ? node.name
              : unescapePointerToken(dataPath.split('/').at(-1)),
        },
      })
    }
  },
}
