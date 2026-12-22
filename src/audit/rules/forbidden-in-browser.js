import { isForbiddenMethod, isForbiddenRequestHeader } from '../../openapi/forbidden.js'
import { placeOf, sentByTheApi } from '../locate.js'
import { nodeAt } from '../ref-pointer.js'

export const forbiddenInBrowser = {
  id: 'forbidden-in-browser',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Parameter' || node.in !== 'header' || typeof node.name !== 'string') continue
      if (sentByTheApi(dataPath)) continue
      const place = placeOf(ctx.operations, dataPath)
      const param = nodeAt(ctx.document, dataPath) ?? node
      const forbidden = declaredValues(param).some((value) =>
        isForbiddenRequestHeader(node.name, value),
      )
      check(!forbidden, { ...place, dataPath, params: { name: node.name } })
    }
    for (const entry of ctx.operations) {
      if (entry.kind !== 'operation') continue
      check(!isForbiddenMethod(entry.method), {
        op: entry,
        params: { name: entry.method.toUpperCase() },
      })
    }
  },
}

function declaredValues(param) {
  const values = [undefined, param.example]
  const schema = param.schema && typeof param.schema === 'object' ? param.schema : {}
  values.push(schema.const, schema.default, schema.example)
  for (const list of [schema.enum, schema.examples]) {
    if (Array.isArray(list)) values.push(...list)
  }
  if (param.examples && typeof param.examples === 'object') {
    for (const example of Object.values(param.examples)) {
      if (example && typeof example === 'object') values.push(example.value, example.dataValue)
    }
  }
  return values.filter((value, index) => index === 0 || typeof value === 'string')
}
