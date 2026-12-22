import { effectiveSecurity } from '../security.js'
import { toolOperations } from '../tool-inputs.js'

const SAFE_METHODS = new Set([
  'get',
  'head',
  'options',
  'trace',
  'query',
  'search',
  'propfind',
  'report',
])

export const operationUnsecured = {
  id: 'operation-unsecured',
  category: 'security',
  severity: 'warning',
  run(ctx, check) {
    const operations = toolOperations(ctx)
    if (!operations.length) return
    if (documentsNoAuthentication(ctx, operations)) {
      check(false, {
        location: 'components.securitySchemes',
        dataPath: '/components/securitySchemes',
        params: { access: 'omitted' },
      })
      return
    }
    for (const entry of operations) {
      const { alternatives, declared, anonymous } = effectiveSecurity(ctx, entry)
      if (declared && anonymous) {
        check(false, {
          op: entry,
          dataPath: Array.isArray(entry.op.security) ? `${entry.pointer}/security` : entry.pointer,
          severity: 'info',
          params: { access: 'declared' },
        })
        continue
      }
      if (declared && !alternatives.length) continue
      check(declared, {
        op: entry,
        severity: SAFE_METHODS.has(entry.method) ? 'info' : 'warning',
        params: { access: 'omitted' },
      })
    }
  },
}

function documentsNoAuthentication(ctx, operations) {
  const schemes = ctx.document.components?.securitySchemes
  if (schemes && typeof schemes === 'object' && Object.keys(schemes).length) return false
  return !operations.some((entry) => effectiveSecurity(ctx, entry).declared)
}
