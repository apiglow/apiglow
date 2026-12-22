import { isUriReference } from '../uri.js'

export const selfUri = {
  id: 'self-uri',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const self = ctx.source?.$self
    if (ctx.version.minor < 2 || typeof self !== 'string' || isUriReference(self)) return
    check(false, { location: '$self', dataPath: '/$self', params: { value: self } })
  },
}
