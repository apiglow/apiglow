import { mediaEssence } from '../../openapi/body-kind.js'
import { declaresHeader, responsesWhere } from '../response-sites.js'

const BYTERANGES = 'multipart/byteranges'

export const partialContentRange = {
  id: 'partial-content-range',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    for (const { response, site } of responsesWhere(ctx, (status) => status === '206')) {
      const content = response.content
      const multipart =
        content !== null &&
        typeof content === 'object' &&
        !Array.isArray(content) &&
        Object.keys(content).some((mediaType) => mediaEssence(mediaType) === BYTERANGES)
      check(multipart || declaresHeader(response, 'content-range'), {
        ...site,
        params: { status: '206' },
      })
    }
  },
}
