import { isToken } from '../http-token.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

export const runtimeExpressionSyntax = {
  id: 'runtime-expression-syntax',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const report = (expression, dataPath) =>
      check(false, { ...placeOf(ctx.operations, dataPath), dataPath, params: { expression } })
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Callback') {
        for (const key of Object.keys(node)) {
          if (key.startsWith('x-')) continue
          for (const expression of expressionsIn(key)) {
            if (!isExpression(expression)) report(expression, `${dataPath}${pointer(key)}`)
          }
        }
      } else if (type === 'Link') {
        const values = []
        if (
          node.parameters &&
          typeof node.parameters === 'object' &&
          !Array.isArray(node.parameters)
        ) {
          for (const [name, value] of Object.entries(node.parameters)) {
            values.push([value, `${dataPath}${pointer('parameters', name)}`])
          }
        }
        if (node.requestBody !== undefined)
          values.push([node.requestBody, `${dataPath}/requestBody`])
        for (const [value, at] of values) {
          if (typeof value !== 'string') continue
          for (const expression of expressionsIn(value)) {
            if (!isExpression(expression)) report(expression, at)
          }
        }
      }
    }
  },
}

function expressionsIn(text) {
  if (text.startsWith('$')) return [text]
  return [...text.matchAll(/\{(\$[^}]*)\}/g)].map((match) => match[1])
}

function isExpression(text) {
  if (text === '$url' || text === '$method' || text === '$statusCode') return true
  const match = /^\$(request|response)\.(.*)$/s.exec(text)
  if (!match) return false
  const source = match[2]
  if (source.startsWith('header.')) return isToken(source.slice('header.'.length))
  if (source.startsWith('query.') || source.startsWith('path.')) return true
  if (source === 'body') return true
  if (!source.startsWith('body#')) return false
  return isJsonPointer(source.slice('body#'.length))
}

function isJsonPointer(text) {
  if (text === '') return true
  if (!text.startsWith('/')) return false
  return !/~(?![01])/.test(text)
}
