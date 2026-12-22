import { isSupportedOpenapi } from '../../openapi/versions.js'
import { describeValue } from '../value-check.js'

export const documentOpenapi = {
  id: 'document-openapi',
  category: 'correctness',
  severity: 'error',
  file: true,
  run(ctx, check) {
    const { found, dataPath } = ctx.mapping ? declaredVersion(ctx.source) : held(ctx.content)
    check(found === null, { location: dataPath.slice(1), dataPath, params: { found } })
  },
}

function declaredVersion(document) {
  const { openapi, swagger } = document
  if (typeof openapi === 'string') {
    return isSupportedOpenapi(openapi)
      ? { found: null, dataPath: '/openapi' }
      : { found: `openapi: ${openapi}`, dataPath: '/openapi' }
  }
  if (openapi === undefined && swagger !== undefined && swagger !== null) {
    return { found: `swagger: ${describe(swagger)}`, dataPath: '/swagger' }
  }
  return { found: null, dataPath: '' }
}

function held(content) {
  if (content === undefined || content === null) return { found: '(empty)', dataPath: '' }
  if (Array.isArray(content)) return { found: '[…]', dataPath: '' }
  return { found: describeValue(content), dataPath: '' }
}

const describe = (value) => (typeof value === 'string' ? value : describeValue(value))
