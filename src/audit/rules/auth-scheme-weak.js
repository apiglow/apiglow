import { isCleartext } from '../../openapi/mixed-content.js'
import { SEVERITY_WEIGHT } from '../constants.js'
import { effectiveSecurity, operationServerUrls, schemeNamed } from '../security.js'
import { toolOperations } from '../tool-inputs.js'

export const authSchemeWeak = {
  id: 'auth-scheme-weak',
  category: 'security',
  severity: 'error',
  run(ctx, check) {
    for (const entry of toolOperations(ctx)) {
      let worst = null
      for (const alternative of effectiveSecurity(ctx, entry).alternatives) {
        for (const name of Object.keys(alternative)) {
          const severity = transportSeverity(schemeNamed(ctx, name))
          if (severity && (!worst || SEVERITY_WEIGHT[severity] > SEVERITY_WEIGHT[worst.severity]))
            worst = { name, severity }
        }
      }
      if (!worst) continue
      const url = operationServerUrls(ctx, entry).find(isCleartext)
      check(url === undefined, {
        op: entry,
        severity: worst.severity,
        params: { scheme: worst.name, url },
      })
    }
  },
}

function transportSeverity(scheme) {
  if (!scheme) return null
  if (scheme.type === 'mutualTLS' || scheme.type === 'oauth2' || scheme.type === 'openIdConnect')
    return 'error'
  if (scheme.type !== 'http' || typeof scheme.scheme !== 'string') return null
  const name = scheme.scheme.toLowerCase()
  if (name === 'bearer') return 'error'
  return name === 'basic' ? 'warning' : null
}
