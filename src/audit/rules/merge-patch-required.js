import { listOf } from '../../openapi/model.js'
import { mediaEssence } from '../../openapi/body-kind.js'
import { operationContents } from '../schema-walk.js'

const MERGE_PATCH = 'application/merge-patch+json'

export const mergePatchRequired = {
  id: 'merge-patch-required',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of ctx.operations) {
      for (const { kind, mediaType, content, dataPath } of operationContents(entry)) {
        if (kind !== 'request' || mediaEssence(mediaType) !== MERGE_PATCH) continue
        const schema = content.schema
        if (!schema || typeof schema !== 'object') continue
        const required = [schema, ...listOf(schema.allOf)].flatMap((part) =>
          part && typeof part === 'object' ? listOf(part.required) : [],
        )
        const names = [...new Set(required.filter((name) => typeof name === 'string'))]
        if (!names.length) continue
        check(false, {
          op: entry,
          dataPath: `${dataPath}/schema`,
          params: { properties: names.join(', ') },
        })
      }
    }
  },
}
