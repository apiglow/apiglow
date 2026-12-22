import {
  documentResponses,
  headerExamples,
  parseImfFixdate,
  parseStructuredDate,
} from '../deprecation-headers.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

export const sunsetBeforeDeprecation = {
  id: 'sunset-before-deprecation',
  category: 'deprecation',
  severity: 'error',
  run(ctx, check) {
    for (const { dataPath, headers } of documentResponses(ctx)) {
      const deprecation = headers.get('deprecation')
      const sunset = headers.get('sunset')
      if (!deprecation || !sunset) continue
      const deprecated = firstParsed(deprecation.header, parseStructuredDate)
      const removed = firstParsed(sunset.header, parseImfFixdate)
      if (!deprecated || !removed) continue
      const at = `${dataPath}${pointer('headers', sunset.key)}`
      check(removed.time >= deprecated.time, {
        ...placeOf(ctx.operations, at),
        dataPath: at,
        params: { sunset: removed.value, deprecation: deprecated.value },
      })
    }
  },
}

function firstParsed(header, parse) {
  for (const value of headerExamples(header)) {
    const time = parse(value)
    if (time !== null) return { value, time }
  }
  return null
}
