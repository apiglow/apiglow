import { pointer } from '../pointer.js'
import { hasText } from '../text.js'
import { isSpdxExpression } from '../spdx.js'

const FIELDS = [
  { field: 'contact', filled: (value) => hasText(value.url) || hasText(value.email) },
  {
    field: 'license',
    filled: (value) =>
      hasText(value.identifier) ||
      hasText(value.url) ||
      (typeof value.name === 'string' && isSpdxExpression(value.name.trim())),
  },
]

export const infoMetadata = {
  id: 'info-metadata',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    const info = ctx.document.info ?? {}
    for (const { field, filled } of FIELDS) {
      const value = info[field]
      check(Boolean(value) && typeof value === 'object' && filled(value), {
        location: `info.${field}`,
        dataPath: pointer('info', field),
        params: { field },
      })
    }
  },
}
