import { declaresHeader, responsesWhere } from '../response-sites.js'

export const methodNotAllowedAllow = {
  id: 'method-not-allowed-allow',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    for (const { response, site } of responsesWhere(ctx, (status) => status === '405')) {
      check(declaresHeader(response, 'allow'), { ...site, params: { status: '405' } })
    }
  },
}
