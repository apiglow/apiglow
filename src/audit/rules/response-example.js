import { componentNames, placeOf } from '../locate.js'
import { hasRealExample } from '../placeholder-example.js'
import { pointer } from '../pointer.js'
import { responsesWhere } from '../response-sites.js'
import { carriesFile } from '../schema-walk.js'
import { isObject } from '../value-check.js'

const SUCCESS = /^2(\d\d|XX)$/

export const responseExample = {
  id: 'response-example',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    const schemaNames = componentNames(ctx.document, 'schemas')
    const payloads = new Map()
    for (const { response, status, site } of responsesWhere(ctx, (s) => SUCCESS.test(s))) {
      if (!isObject(response.content)) continue
      let schema = null
      let example = false
      for (const [mediaType, media] of Object.entries(response.content)) {
        if (!isObject(media) || carriesFile({ mediaType, content: media })) continue
        const payload = media.schema ?? media.itemSchema
        if (!isObject(payload)) continue
        schema ??= payload
        example ||= hasRealExample(media, payload)
      }
      if (!schema) continue
      const name = schemaNames.get(schema)
      const key = name === undefined ? response : schema
      if (!payloads.has(key)) {
        const at = name === undefined ? site : schemaSite(ctx, name)
        payloads.set(key, { target: { ...at, params: { status } }, example: true })
      }
      payloads.get(key).example &&= example
    }
    for (const { target, example } of payloads.values()) check(example, target)
  },
}

function schemaSite(ctx, name) {
  const dataPath = pointer('components', 'schemas', name)
  return { ...placeOf(ctx.operations, dataPath), dataPath }
}
