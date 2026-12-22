import { pointer } from '../pointer.js'

const REQUIRED_URLS = {
  implicit: ['authorizationUrl'],
  password: ['tokenUrl'],
  clientCredentials: ['tokenUrl'],
  authorizationCode: ['authorizationUrl', 'tokenUrl'],
  deviceAuthorization: ['deviceAuthorizationUrl', 'tokenUrl'],
}

export const oauthFlowUrls = {
  id: 'oauth-flow-urls',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    for (const [name, scheme] of Object.entries(ctx.document.components?.securitySchemes ?? {})) {
      if (scheme?.type !== 'oauth2' || !scheme.flows || typeof scheme.flows !== 'object') continue
      for (const [key, flow] of Object.entries(scheme.flows)) {
        if (!flow || typeof flow !== 'object') continue
        for (const url of REQUIRED_URLS[key] ?? []) {
          check(typeof flow[url] === 'string' && Boolean(flow[url].trim()), {
            location: `components.securitySchemes.${name}.flows.${key}`,
            dataPath: pointer('components', 'securitySchemes', name, 'flows', key, url),
            params: { name, flow: key, url },
          })
        }
      }
    }
  },
}
