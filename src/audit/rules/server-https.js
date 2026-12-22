import { placeOf, sentByTheApi } from '../locate.js'
import { isCleartext } from '../../openapi/mixed-content.js'
import { serverDefaultUrl } from '../security.js'

export const serverHttps = {
  id: 'server-https',
  category: 'security',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Server' || typeof node.url !== 'string' || sentByTheApi(dataPath)) continue
      const place = placeOf(ctx.operations, dataPath)
      const url = serverDefaultUrl(ctx, node)
      check(!isCleartext(url), { ...place, dataPath: `${dataPath}/url`, params: { url } })
    }
  },
}
