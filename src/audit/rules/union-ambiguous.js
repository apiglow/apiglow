import { enumOf, listOf } from '../../openapi/model.js'
import { placeInput, valueTypes } from '../input-shape.js'
import { hasText } from '../text.js'
import { toolInputs, toolOperations, walkInputSchema } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

const MAX_MEMBER_DEPTH = 3

export const unionAmbiguous = {
  id: 'union-ambiguous',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    const seen = new Set()
    for (const entry of toolOperations(ctx)) {
      for (const input of toolInputs(entry)) {
        walkInputSchema(
          input.schema,
          input.dataPath,
          (schema, dataPath) => {
            for (const keyword of ['oneOf', 'anyOf']) {
              const branches = listOf(schema[keyword])
              if (branches.length < 2 || enumOf(schema)?.union) continue
              const clash = isObject(schema.discriminator) ? null : firstClash(branches)
              check(!clash, {
                ...placeInput(ctx, entry, schema, dataPath),
                params: { keyword, ...clash },
              })
            }
          },
          seen,
        )
      }
    }
  },
}

function firstClash(branches) {
  const candidates = branches
    .map((branch, index) => ({
      index,
      constant: isConstant(branch),
      kinds: kindsOf(branch, 0),
      texts: textsOf(branch, 0),
      keys: keysOf(branch, 0),
      itemKinds: kindsOf(branch?.items, 0),
    }))
    .filter(({ constant }) => !constant)
  for (const [at, a] of candidates.entries()) {
    for (const b of candidates.slice(at + 1)) {
      if (tellsApart(a.texts, b.texts) || tellsApart(b.texts, a.texts)) continue
      const type = [...a.kinds].find((kind) => b.kinds.has(kind))
      if (!type) continue
      if (type === 'object' && keyed(a.keys, b.keys) && keyed(b.keys, a.keys)) continue
      if (type === 'object' && valueKeyed(a.keys, b.keys)) continue
      if (type === 'array' && disjoint(a.itemKinds, b.itemKinds)) continue
      return { first: a.index, second: b.index, type }
    }
  }
  return null
}

function disjoint(kinds, others) {
  return kinds.size > 0 && others.size > 0 && ![...kinds].some((kind) => others.has(kind))
}

function keyed(keys, others) {
  return [...keys.required].some((name) => !others.declared.has(name))
}

function valueKeyed(keys, others) {
  return [...keys.required].some((name) => {
    const values = keys.values.get(name)
    const otherValues = others.values.get(name)
    if (!values || !otherValues || !others.required.has(name)) return false
    return ![...values].some((value) => otherValues.has(value))
  })
}

function isConstant(schema) {
  if (!isObject(schema)) return false
  return schema.const !== undefined || (Array.isArray(schema.enum) && schema.enum.length === 1)
}

function tellsApart(texts, others) {
  return [...texts].some((text) => !others.has(text))
}

function kindsOf(schema, depth) {
  const kinds = new Set(valueTypes(schema).map((type) => (type === 'integer' ? 'number' : type)))
  if (kinds.size || depth >= MAX_MEMBER_DEPTH || !isObject(schema)) return kinds
  for (const member of listOf(schema.allOf)) {
    for (const kind of kindsOf(member, depth + 1)) kinds.add(kind)
  }
  return kinds
}

function keysOf(
  schema,
  depth,
  keys = { required: new Set(), declared: new Set(), values: new Map() },
) {
  if (!isObject(schema)) return keys
  for (const name of listOf(schema.required)) keys.required.add(name)
  if (isObject(schema.properties)) {
    for (const [name, property] of Object.entries(schema.properties)) {
      keys.declared.add(name)
      const values = constants(property)
      if (values && !keys.values.has(name)) keys.values.set(name, values)
    }
  }
  if (depth < MAX_MEMBER_DEPTH) {
    for (const member of listOf(schema.allOf)) keysOf(member, depth + 1, keys)
  }
  return keys
}

function constants(schema) {
  if (!isObject(schema)) return null
  const values = schema.const !== undefined ? [schema.const] : schema.enum
  return Array.isArray(values) ? new Set(values.map((value) => JSON.stringify(value))) : null
}

function textsOf(schema, depth, texts = new Set()) {
  if (!isObject(schema)) return texts
  for (const text of [schema.title, schema.description]) {
    if (hasText(text)) texts.add(text.trim())
  }
  if (depth < MAX_MEMBER_DEPTH) {
    for (const member of listOf(schema.allOf)) textsOf(member, depth + 1, texts)
  }
  return texts
}
