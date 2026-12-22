import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { hasText, isSubstantive } from '../text.js'

const FIELDS = {
  Info: [
    ['title', 'info.title'],
    ['summary', 'info.summary'],
  ],
  Tag: [['summary', 'tags.summary']],
  Response: [['summary', 'responses.summary']],
}

export const placeholderText = {
  id: 'placeholder-text',
  category: 'completeness',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      for (const [key, field] of FIELDS[type] ?? []) {
        const value = node[key]
        if (!hasText(value)) continue
        const at = `${dataPath}${pointer(key)}`
        check(isSubstantive(value), {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { field, value },
        })
      }
    }
  },
}
