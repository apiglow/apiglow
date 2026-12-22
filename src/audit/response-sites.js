import { componentNames, placeOf } from './locate.js'
import { pointer } from './pointer.js'
import { toolOperations } from './tool-inputs.js'
import { isObject } from './value-check.js'

export function* responsesWhere(ctx, matches) {
  const components = componentNames(ctx.document, 'responses')
  const seen = new Set()
  for (const entry of toolOperations(ctx)) {
    const responses = entry.op.responses
    if (!isObject(responses)) continue
    for (const [status, response] of Object.entries(responses)) {
      if (!matches(status) || !isObject(response) || typeof response.$ref === 'string') continue
      const name = components.get(response)
      if (name === undefined) {
        const dataPath = `${entry.pointer}${pointer('responses', status)}`
        yield { response, status, site: { op: entry, dataPath } }
        continue
      }
      if (seen.has(response)) continue
      seen.add(response)
      const dataPath = pointer('components', 'responses', name)
      yield { response, status, site: { ...placeOf(ctx.operations, dataPath), dataPath } }
    }
  }
}

const BODYLESS = /^(1\d\d|1XX|204|205|304)$/i

export function forbidsContent(status, method) {
  return method === 'head' || BODYLESS.test(status)
}

export function declaresHeader(response, name) {
  const headers = response.headers
  return isObject(headers) && Object.keys(headers).some((key) => key.toLowerCase() === name)
}
