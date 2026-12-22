import { placeOf } from '../locate.js'
import { mediaTypeAt } from '../media-family.js'
import { pointer } from '../pointer.js'
import { internalTarget, nodeAt } from '../ref-pointer.js'
import { isObject } from '../value-check.js'

const PROBLEM = 'application/problem+json'
const RESPONSE_MEDIA = /\/responses\/[^/]+\/content\/[^/]+$/
const MEMBERS = [
  ['type', ['string']],
  ['status', ['number', 'integer']],
  ['title', ['string']],
  ['detail', ['string']],
  ['instance', ['string']],
]
const MAX_DEPTH = 8

export const problemDetailsShape = {
  id: 'problem-details-shape',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const seen = new Set()
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'MediaType' || !RESPONSE_MEDIA.test(dataPath)) continue
      if (mediaTypeAt(dataPath) !== PROBLEM) continue
      const schemaPath = `${dataPath}${pointer('schema')}`
      const schema = nodeAt(ctx.document, schemaPath)
      if (!isObject(schema) || seen.has(schema)) continue
      seen.add(schema)
      const ref = isObject(node.schema) ? internalTarget(node.schema.$ref) : null
      const at = ref?.startsWith('/components/schemas/') ? ref : schemaPath
      const member = offence(schema)
      check(member === null, {
        ...placeOf(ctx.operations, at),
        dataPath: at,
        params: member === null ? {} : { member },
      })
    }
  },
}

function offence(root) {
  const layers = allOfLayers(root)
  for (const schema of layers) {
    if (schema.items !== undefined || excludes(schema.type, ['object'])) return '$'
  }
  for (const [name, allowed] of MEMBERS) {
    for (const schema of layers) {
      const member = isObject(schema.properties) ? schema.properties[name] : undefined
      if (isObject(member) && excludes(member.type, allowed)) return `$.${name}`
    }
  }
  return null
}

function allOfLayers(root) {
  const layers = []
  const visit = (schema, depth) => {
    if (!isObject(schema) || depth > MAX_DEPTH || layers.includes(schema)) return
    layers.push(schema)
    if (Array.isArray(schema.allOf)) for (const member of schema.allOf) visit(member, depth + 1)
  }
  visit(root, 0)
  return layers
}

function excludes(type, allowed) {
  const types = typeof type === 'string' ? [type] : Array.isArray(type) ? type : null
  if (!types?.length) return false
  return !types.some((t) => allowed.includes(t))
}
