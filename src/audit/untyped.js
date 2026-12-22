import { bodyKind } from '../openapi/body-kind.js'
import { listOf } from '../openapi/model.js'
import { placeInput, saysNothing } from './input-shape.js'
import { pointer } from './pointer.js'
import { SCHEMA_DEPTH } from './schema-walk.js'
import { payloadChildren, toolInputs } from './tool-inputs.js'
import { isObject } from './value-check.js'

const VALUE_KEYWORDS = new Set(['properties', 'items', 'prefixItems'])

export function judgeUntyped(ctx, payloads, check, skip = new Set()) {
  const seen = { request: new Set(), response: new Set() }
  const held = new Set()
  const met = new Map()
  for (const { entry, side, schema: root, dataPath, judgeRoot, blankAt } of payloads) {
    const report = reporter(ctx, entry, check)
    if (root === undefined) {
      if (blankAt) report(null, blankAt, [[[], true]])
      continue
    }
    if (root === true && judgeRoot) report(null, dataPath, [[[], true]])
    if (isObject(root) && judgeRoot) held.add(root)
    const walk = (schema, path, depth) => {
      if (!isObject(schema) || depth > SCHEMA_DEPTH || seen[side].has(schema)) return
      seen[side].add(schema)
      if (!met.has(schema)) met.set(schema, { entry, dataPath: path })
      for (const [child, childPath] of payloadChildren(schema, path, side)) {
        if (VALUE_KEYWORDS.has(childPath.slice(path.length + 1).split('/')[0])) held.add(child)
        walk(child, childPath, depth + 1)
      }
    }
    walk(root, dataPath, 0)
  }
  for (const [schema, { entry, dataPath }] of met) {
    if (skip.has(schema)) continue
    const verdicts = []
    if (held.has(schema)) verdicts.push([[], saysNothing(schema)])
    for (const segments of booleanTrueChildren(schema)) verdicts.push([segments, true])
    if (verdicts.length) reporter(ctx, entry, check)(schema, dataPath, verdicts)
  }
}

function reporter(ctx, entry, check) {
  return (schema, dataPath, verdicts) => {
    const place = placeInput(ctx, entry, schema, dataPath)
    for (const [segments, untyped] of verdicts) {
      check(!untyped, { ...place, dataPath: `${place.dataPath}${pointer(...segments)}` })
    }
  }
}

export function* inputPayloads(entry) {
  for (const input of toolInputs(entry)) {
    const json = input.kind === 'body' && bodyKind({ mediaType: input.mediaType }) === 'json'
    yield {
      entry,
      side: 'request',
      schema: input.schema,
      dataPath: input.dataPath,
      judgeRoot: input.kind === 'parameter' || json,
      blankAt: json ? input.dataPath.slice(0, -'/schema'.length) : null,
    }
  }
}

function* booleanTrueChildren(schema) {
  if (schema.properties && typeof schema.properties === 'object') {
    for (const [name, sub] of Object.entries(schema.properties)) {
      if (sub === true) yield ['properties', name]
    }
  }
  if (schema.items === true) yield ['items']
  for (const [index, sub] of listOf(schema.prefixItems).entries()) {
    if (sub === true) yield ['prefixItems', index]
  }
}
