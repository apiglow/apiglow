import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const SEVERITY = { password: 'error', implicit: 'warning' }
const FLOWS = [
  'implicit',
  'password',
  'clientCredentials',
  'authorizationCode',
  'deviceAuthorization',
]

export const oauthLegacyFlows = {
  id: 'oauth-legacy-flows',
  category: 'security',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'SecurityScheme' || node.type !== 'oauth2') continue
      const flows = node.flows
      if (!flows || typeof flows !== 'object') continue
      for (const flow of FLOWS) {
        if (!flows[flow] || typeof flows[flow] !== 'object') continue
        const at = `${dataPath}${pointer('flows', flow)}`
        check(!SEVERITY[flow], {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          severity: SEVERITY[flow],
          params: { flow },
        })
      }
    }
  },
}
