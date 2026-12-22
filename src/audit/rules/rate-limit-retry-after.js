import { declaresHeader, responsesWhere } from '../response-sites.js'

export const rateLimitRetryAfter = {
  id: 'rate-limit-retry-after',
  category: 'security',
  severity: 'info',
  run(ctx, check) {
    for (const { response, site } of responsesWhere(ctx, (status) => status === '429')) {
      check(declaresHeader(response, 'retry-after'), { ...site, params: { status: '429' } })
    }
  },
}
