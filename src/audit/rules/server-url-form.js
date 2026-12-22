import { placeOf } from '../locate.js'
import { isUriReference } from '../uri.js'

const TEMPLATE = /\{([^{}]+)\}/g

export const serverUrlForm = {
  id: 'server-url-form',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Server' || typeof node.url !== 'string') continue
      const names = [...node.url.matchAll(TEMPLATE)].map(([, name]) => name)
      const repeated = ctx.version.minor >= 2 && new Set(names).size < names.length
      if (isUriReference(node.url.replace(TEMPLATE, 'x')) && !repeated) continue
      const at = `${dataPath}/url`
      check(false, {
        ...placeOf(ctx.operations, at),
        dataPath: at,
        params: { url: node.url },
      })
    }
  },
}
