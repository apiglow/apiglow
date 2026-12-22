import { pointer } from '../pointer.js'
import { declaresHeader, responsesWhere } from '../response-sites.js'
import { effectiveSecurity } from '../security.js'
import { toolOperations } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

const AUTH_FAILURE = /^(401|403|4XX)$/i

export const securedOpErrors = {
  id: 'secured-op-errors',
  category: 'security',
  severity: 'info',
  run(ctx, check) {
    const secured = toolOperations(ctx).filter((entry) => {
      const { alternatives, anonymous } = effectiveSecurity(ctx, entry)
      return !anonymous && alternatives.length > 0
    })
    const refuses = (entry) =>
      isObject(entry.op.responses) &&
      Object.keys(entry.op.responses).some((status) => AUTH_FAILURE.test(status))
    const params = { missing: '401 / 403' }
    if (secured.length > 1 && !secured.some(refuses)) {
      check(false, { location: 'paths', dataPath: '/paths', params })
    } else {
      for (const entry of secured) {
        check(refuses(entry), {
          op: entry,
          dataPath: `${entry.pointer}${pointer('responses')}`,
          params,
        })
      }
    }
    for (const { response, site } of responsesWhere(ctx, (status) => status === '401')) {
      check(declaresHeader(response, 'www-authenticate'), {
        ...site,
        params: { missing: 'WWW-Authenticate' },
      })
    }
  },
}
