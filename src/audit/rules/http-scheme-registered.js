import { placeOf } from '../locate.js'

// IANA HTTP Authentication Schemes registry, as updated 2025-02-18.
const REGISTERED = new Set([
  'basic',
  'bearer',
  'concealed',
  'digest',
  'dpop',
  'gnap',
  'hoba',
  'mutual',
  'negotiate',
  'oauth',
  'privatetoken',
  'scram-sha-1',
  'scram-sha-256',
  'vapid',
])

export const httpSchemeRegistered = {
  id: 'http-scheme-registered',
  category: 'security',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'SecurityScheme' || node.type !== 'http') continue
      if (typeof node.scheme !== 'string' || !node.scheme) continue
      check(REGISTERED.has(node.scheme.toLowerCase()), {
        ...placeOf(ctx.operations, dataPath),
        dataPath: `${dataPath}/scheme`,
        params: { scheme: node.scheme },
      })
    }
  },
}
