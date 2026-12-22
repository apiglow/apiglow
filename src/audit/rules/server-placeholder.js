import { placeOf, sentByTheApi } from '../locate.js'
import { serverDefaultUrl } from '../security.js'

export const serverPlaceholder = {
  id: 'server-placeholder',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Server' || typeof node.url !== 'string') continue
      if (dataPath.endsWith('/server')) continue
      if (sentByTheApi(dataPath)) continue
      const url = serverDefaultUrl(ctx, node)
      const host = hostOf(url)
      if (host === null) continue
      check(!isReserved(host), {
        ...placeOf(ctx.operations, dataPath),
        dataPath: `${dataPath}/url`,
        params: { url },
      })
    }
  },
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, '') || null
  } catch {
    return null
  }
}

const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org']
const RESERVED_TLDS = ['example', 'invalid']

function isReserved(host) {
  const labels = host.split('.')
  if (RESERVED_TLDS.includes(labels.at(-1))) return true
  return RESERVED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
}
