import { listOf } from '../openapi/model.js'
import { carriesFile, SCHEMA_DEPTH } from './schema-walk.js'
import { pointer } from './pointer.js'
import { isObject } from './value-check.js'

export function toolOperations(ctx) {
  return ctx.operations.filter((entry) => entry.kind === 'operation')
}

export function* toolInputs(entry) {
  for (const { param, dataPath } of entry.parameters) {
    if (param.schema !== undefined) {
      yield { kind: 'parameter', param, schema: param.schema, dataPath: `${dataPath}/schema` }
      continue
    }
    for (const [mediaType, content] of Object.entries(objectOrEmpty(param.content))) {
      const path = `${dataPath}${pointer('content', mediaType, 'schema')}`
      yield { kind: 'parameter', param, schema: content?.schema, dataPath: path }
    }
  }
  const content = objectOrEmpty(entry.op.requestBody?.content)
  for (const [mediaType, media] of Object.entries(content)) {
    if (!media || typeof media !== 'object' || carriesFile({ mediaType, content: media })) continue
    const dataPath = `${entry.pointer}${pointer('requestBody', 'content', mediaType, 'schema')}`
    yield { kind: 'body', mediaType, media, schema: media.schema, dataPath }
  }
}

export function walkInputSchema(root, dataPath, visit, seen = new Set()) {
  const walk = (schema, path, depth) => {
    if (!isObject(schema) || depth > SCHEMA_DEPTH || seen.has(schema)) return
    seen.add(schema)
    visit(schema, path, depth)
    for (const [child, childPath] of payloadChildren(schema, path))
      walk(child, childPath, depth + 1)
  }
  walk(root, dataPath, 0)
}

export function* payloadChildren(schema, dataPath, side = 'request') {
  const unsent = side === 'request' ? 'readOnly' : 'writeOnly'
  if (isObject(schema.properties)) {
    for (const [name, sub] of Object.entries(schema.properties)) {
      if (isObject(sub) && sub[unsent] !== true) {
        yield [sub, `${dataPath}${pointer('properties', name)}`, true]
      }
    }
  }
  for (const keyword of ['patternProperties', 'dependentSchemas']) {
    if (!isObject(schema[keyword])) continue
    for (const [name, sub] of Object.entries(schema[keyword])) {
      if (isObject(sub))
        yield [sub, `${dataPath}${pointer(keyword, name)}`, keyword !== 'dependentSchemas']
    }
  }
  for (const keyword of ['additionalProperties', 'unevaluatedProperties']) {
    if (isObject(schema[keyword])) yield [schema[keyword], `${dataPath}/${keyword}`, true]
  }
  for (const keyword of ['items', 'unevaluatedItems']) {
    if (isObject(schema[keyword])) yield [schema[keyword], `${dataPath}/${keyword}`, false]
  }
  for (const keyword of ['allOf', 'oneOf', 'anyOf', 'prefixItems']) {
    for (const [index, sub] of listOf(schema[keyword]).entries()) {
      if (isObject(sub)) yield [sub, `${dataPath}${pointer(keyword, index)}`, false]
    }
  }
  for (const keyword of ['then', 'else']) {
    if (isObject(schema[keyword])) yield [schema[keyword], `${dataPath}/${keyword}`, false]
  }
}

function objectOrEmpty(value) {
  return isObject(value) ? value : {}
}
