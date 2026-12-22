import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

export const securityScopes = {
  id: 'security-scopes',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const schemes = ctx.document.components?.securitySchemes
    if (!schemes || typeof schemes !== 'object') return
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'SecurityRequirement') continue
      for (const [name, scopes] of Object.entries(node)) {
        const scheme = Object.hasOwn(schemes, name) ? schemes[name] : undefined
        if (!scheme || typeof scheme !== 'object' || !Array.isArray(scopes)) continue
        const declared = declaredScopes(scheme, ctx.version.minor)
        if (declared === null) continue
        for (const [index, scope] of scopes.entries()) {
          if (typeof scope !== 'string' || declared.has(scope)) continue
          const at = `${dataPath}${pointer(name, index)}`
          check(false, {
            ...placeOf(ctx.operations, at),
            dataPath: at,
            params: { scope, name, type: String(scheme.type ?? '') },
          })
        }
      }
    }
  },
}

function declaredScopes(scheme, minor) {
  if (scheme.type === 'oauth2') {
    const flows = scheme.flows
    if (!flows || typeof flows !== 'object') return null
    const names = new Set()
    for (const flow of Object.values(flows)) {
      if (flow?.scopes && typeof flow.scopes === 'object') {
        for (const scope of Object.keys(flow.scopes)) names.add(scope)
      }
    }
    return names
  }
  if (scheme.type === 'openIdConnect') return null
  return minor >= 1 ? null : new Set()
}
