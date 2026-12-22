import { bodyKind } from '../../openapi/body-kind.js'
import { componentNames } from '../locate.js'
import { pointer } from '../pointer.js'
import { forbidsContent } from '../response-sites.js'
import { carriesFile, operationContents } from '../schema-walk.js'
import { toolInputs, toolOperations, walkInputSchema } from '../tool-inputs.js'
import { inputPayloads, judgeUntyped } from '../untyped.js'

export const typeMissing = {
  id: 'type-missing',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    const inputs = new Set()
    for (const entry of toolOperations(ctx)) {
      for (const input of toolInputs(entry)) {
        walkInputSchema(input.schema, input.dataPath, () => {}, inputs)
      }
    }
    const components = componentNames(ctx.document, 'responses')
    const done = new Set()
    const payloads = []
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation') payloads.push(...inputPayloads(entry))
      payloads.push(...responsePayloads(entry, components, done))
    }
    judgeUntyped(ctx, payloads, check, inputs)
  },
}

function* responsePayloads(entry, components, done) {
  for (const { kind, status, mediaType, content, dataPath } of operationContents(entry)) {
    if (kind !== 'response' || done.has(content) || forbidsContent(status, entry.method)) continue
    if (carriesFile({ mediaType, content })) continue
    const name = components.get(entry.op.responses[status])
    if (name !== undefined) done.add(content)
    const base =
      name === undefined ? dataPath : pointer('components', 'responses', name, 'content', mediaType)
    const judgeRoot = bodyKind({ mediaType }) === 'json'
    for (const key of ['schema', 'itemSchema']) {
      if (content[key] === undefined) continue
      yield {
        entry: name === undefined ? entry : null,
        side: 'response',
        schema: content[key],
        dataPath: `${base}/${key}`,
        judgeRoot,
        blankAt: null,
      }
    }
  }
}
