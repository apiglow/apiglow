import {
  documentResponses,
  headerExamples,
  headerSchema,
  parseStructuredDate,
} from '../deprecation-headers.js'
import { placeOf } from '../locate.js'

const DATE_FORMATS = new Set(['date-time', 'date', 'http-date'])

export const deprecationHeaderFormat = {
  id: 'deprecation-header-format',
  category: 'deprecation',
  severity: 'warning',
  run(ctx, check) {
    const seen = new Set()
    for (const { headers } of documentResponses(ctx)) {
      const site = headers.get('deprecation')
      if (!site || seen.has(site.dataPath)) continue
      seen.add(site.dataPath)
      const schema = headerSchema(site.header)
      const examples = headerExamples(site.header)
      if (!schema && !examples.length) continue
      const declared = schemaFault(schema) ?? exampleFault(examples)
      check(declared === null, {
        ...placeOf(ctx.operations, site.dataPath),
        dataPath: site.dataPath,
        params: declared === null ? {} : { declared },
      })
    }
  },
}

function schemaFault(schema) {
  if (!schema) return null
  const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(
    (type) => typeof type === 'string',
  )
  if (types.includes('boolean')) return 'type: boolean'
  if (types.length && !types.includes('string')) return `type: ${types.join(', ')}`
  if (typeof schema.format === 'string' && DATE_FORMATS.has(schema.format)) {
    return `format: ${schema.format}`
  }
  return null
}

function exampleFault(examples) {
  const wrong = examples.find((value) => parseStructuredDate(value) === null)
  if (wrong === undefined) return null
  const text = JSON.stringify(wrong) ?? String(wrong)
  return text.length > 40 ? `${text.slice(0, 39)}…` : text
}
