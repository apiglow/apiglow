import { componentNames, placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { forbidsContent } from '../response-sites.js'
import { isObject } from '../value-check.js'

export const bodylessStatus = {
  id: 'bodyless-status',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const components = componentNames(ctx.document, 'responses')
    const seen = new Set()
    for (const entry of ctx.operations) {
      const responses = entry.op.responses
      if (!isObject(responses)) continue
      const head = entry.method === 'head'
      for (const [status, response] of Object.entries(responses)) {
        if (!isObject(response) || typeof response.$ref === 'string') continue
        if (!forbidsContent(status, entry.method)) continue
        const name = components.get(response)
        let site
        if (name === undefined || head) {
          // A component's `content` has no pointer under the operation: the finding stops at the
          // `$ref`.
          const at = name === undefined ? ['responses', status, 'content'] : ['responses', status]
          site = { op: entry, dataPath: `${entry.pointer}${pointer(...at)}` }
        } else {
          if (seen.has(response)) continue
          seen.add(response)
          const dataPath = pointer('components', 'responses', name, 'content')
          site = { ...placeOf(ctx.operations, dataPath), dataPath }
        }
        const content = response.content
        const declares = isObject(content) && Object.keys(content).length > 0
        check(!declares, { ...site, params: { status } })
      }
    }
  },
}
