import { placeOf } from '../locate.js'
import { nodeAt } from '../ref-pointer.js'

const BY_LOCATION = {
  path: ['matrix', 'label', 'simple'],
  query: ['form', 'spaceDelimited', 'pipeDelimited', 'deepObject'],
  header: ['simple'],
  cookie: ['form', 'cookie'],
  querystring: [],
}

const BY_TYPE = {
  deepObject: ['object'],
  spaceDelimited: ['array', 'object'],
  pipeDelimited: ['array', 'object'],
}

export const parameterStyleValid = {
  id: 'parameter-style-valid',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Parameter' || typeof node.style !== 'string') continue
      const allowed = BY_LOCATION[node.in]
      if (!allowed) continue
      const at = `${dataPath}/style`
      const target = { ...placeOf(ctx.operations, at), dataPath: at }
      if (!allowed.includes(node.style)) {
        if (knownStyle(node.style)) {
          check(false, {
            ...target,
            params: { name: String(node.name), style: node.style, in: node.in },
          })
        }
        continue
      }
      const types = declaredTypes(nodeAt(ctx.document, `${dataPath}/schema`))
      const wanted = BY_TYPE[node.style]
      if (!wanted || !types.length || types.some((t) => wanted.includes(t))) continue
      check(false, {
        ...target,
        params: { name: String(node.name), style: node.style, in: node.in },
      })
    }
  },
}

function knownStyle(style) {
  return Object.values(BY_LOCATION).some((styles) => styles.includes(style))
}

function declaredTypes(schema) {
  if (!schema || typeof schema !== 'object') return []
  const declared = Array.isArray(schema.type) ? schema.type : [schema.type]
  return declared.filter((t) => typeof t === 'string' && t !== 'null')
}
