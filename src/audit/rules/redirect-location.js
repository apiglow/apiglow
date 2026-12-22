import { declaresHeader, responsesWhere } from '../response-sites.js'

const REDIRECTS = ['301', '302', '303', '307', '308']

export const redirectLocation = {
  id: 'redirect-location',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    for (const { response, status, site } of responsesWhere(ctx, (s) => REDIRECTS.includes(s))) {
      check(declaresHeader(response, 'location'), { ...site, params: { status } })
    }
  },
}
