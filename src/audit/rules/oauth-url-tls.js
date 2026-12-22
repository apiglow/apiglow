import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { isCleartext } from '../../openapi/mixed-content.js'
import { documentUrl } from '../security.js'

const FLOW_URLS = {
  implicit: ['authorizationUrl', 'refreshUrl'],
  password: ['tokenUrl', 'refreshUrl'],
  clientCredentials: ['tokenUrl', 'refreshUrl'],
  authorizationCode: ['authorizationUrl', 'tokenUrl', 'refreshUrl'],
  deviceAuthorization: ['deviceAuthorizationUrl', 'tokenUrl', 'refreshUrl'],
}

const SCHEME_URLS = { openIdConnect: 'openIdConnectUrl', oauth2: 'oauth2MetadataUrl' }

export const oauthUrlTls = {
  id: 'oauth-url-tls',
  category: 'security',
  severity: 'error',
  run(ctx, check) {
    const grade = (url, field, dataPath) => {
      if (typeof url !== 'string') return
      check(!isCleartext(documentUrl(ctx, url)), {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: { field, url },
      })
    }
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'SecurityScheme') continue
      const own = SCHEME_URLS[node.type]
      if (own) grade(node[own], own, `${dataPath}${pointer(own)}`)
      if (node.type !== 'oauth2' || !node.flows || typeof node.flows !== 'object') continue
      for (const [key, fields] of Object.entries(FLOW_URLS)) {
        const flow = node.flows[key]
        if (!flow || typeof flow !== 'object') continue
        for (const field of fields) {
          grade(flow[field], field, `${dataPath}${pointer('flows', key, field)}`)
        }
      }
    }
  },
}
