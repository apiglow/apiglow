import { placeOf } from '../locate.js'
import { fieldSpelling, OBJECTS, PATTERNED } from '../openapi-objects.js'
import { pointer } from '../pointer.js'
import { DRAFT_ERA_KEYWORDS, SCHEMA_KEYWORDS, SCHEMA_KEYWORDS_30 } from '../schema-keywords.js'

const KEYWORDS_31 = [...SCHEMA_KEYWORDS].filter(
  (keyword) => !SCHEMA_KEYWORDS_30.has(keyword) && !DRAFT_ERA_KEYWORDS.has(keyword),
)

export const versionConstruct = {
  id: 'version-construct',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const declared = ctx.version.raw
    const covers = (since) =>
      ctx.version.major > 3 || (ctx.version.major === 3 && ctx.version.minor >= since)
    const report = (since, construct, target) =>
      check(covers(since), { ...target, params: { construct, since: `3.${since}`, declared } })

    for (const { type, expected, since: refSince, node, dataPath } of ctx.objects) {
      if (type === 'Reference' && refSince) {
        const at = `${dataPath}/$ref`
        const target = covers(refSince)
          ? { dataPath: at }
          : { ...placeOf(ctx.operations, at), dataPath: at }
        report(refSince, fieldSpelling(expected, '$ref'), target)
      }
      if (type === 'Schema' || type === 'Reference' || PATTERNED.has(type)) continue
      for (const [key, field] of Object.entries(OBJECTS[type])) {
        if (node[key] === undefined) continue
        const versioned = field.since ? null : field.values?.find((v) => v.value === node[key])
        const since = field.since ?? versioned?.since
        if (!since) continue
        const at = `${dataPath}${pointer(key)}`
        // `placeOf` on a finding only: a large document passes tens of thousands of these checks.
        const target = covers(since)
          ? { dataPath: at }
          : { ...placeOf(ctx.operations, at), dataPath: at }
        report(since, field.since ? fieldSpelling(type, key) : `${key}: ${node[key]}`, target)
      }
    }

    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (Array.isArray(schema.type)) {
        report(1, 'type: [...]', { op, location, dataPath: `${dataPath}/type` })
      }
      for (const keyword of KEYWORDS_31) {
        if (schema[keyword] === undefined) continue
        report(1, keyword, { op, location, dataPath: `${dataPath}/${keyword}` })
      }
    }
  },
}
