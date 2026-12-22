import { enumOf } from '../../openapi/model.js'
import { shareCredit } from '../constants.js'
import { placeInput } from '../input-shape.js'
import { abbreviate, isSubstantive } from '../text.js'
import { SCHEMA_DEPTH } from '../schema-walk.js'
import { payloadChildren, toolInputs, toolOperations } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

export const enumValuesUndescribed = {
  id: 'enum-values-undescribed',
  category: 'agent',
  severity: 'info',
  run(ctx, check) {
    const reached = new Map()
    const reach = (schema, dataPath, depth, inherited, entry) => {
      if (!isObject(schema) || depth > SCHEMA_DEPTH) return
      let site = reached.get(schema)
      if (!site) {
        site = { entry, dataPath, contexts: new Map() }
        reached.set(schema, site)
      }
      const key = inherited.join('\u0000')
      if (site.contexts.has(key)) return
      site.contexts.set(key, inherited)
      const passed = withText(inherited, schema.description)
      const held = new Set(heldSchemas(schema))
      for (const [child, childPath] of payloadChildren(schema, dataPath)) {
        reach(child, childPath, depth + 1, held.has(child) ? passed : [], entry)
      }
    }
    for (const entry of toolOperations(ctx)) {
      for (const input of toolInputs(entry)) {
        const inherited = input.kind === 'parameter' ? withText([], input.param.description) : []
        reach(input.schema, input.dataPath, 0, inherited, entry)
      }
    }
    for (const [schema, { entry, dataPath, contexts }] of reached) {
      const missing = unexplained(schema, [...contexts.values()])
      if (!missing) continue
      check(shareCredit(missing.list.length, missing.count), {
        ...placeInput(ctx, entry, schema, dataPath),
        params: { count: missing.count, missing: abbreviate(missing.list) },
      })
    }
  },
}

function withText(texts, text) {
  if (typeof text !== 'string' || !text.trim()) return texts
  const lower = text.toLowerCase()
  return texts.includes(lower) ? texts : [...texts, lower].sort()
}

function heldSchemas(schema) {
  const held = [schema.items]
  for (const keyword of ['allOf', 'oneOf', 'anyOf', 'prefixItems']) {
    if (Array.isArray(schema[keyword])) held.push(...schema[keyword])
  }
  return held.filter(isObject)
}

function unexplained(schema, contexts) {
  const read = enumOf(schema)
  if (!read) return null
  const entries = read.values
    .map((value, index) => ({ value, description: read.descriptions?.[index] }))
    .filter(({ value }) => value !== null)
  if (entries.length < 2 || entries.every(({ value }) => typeof value === 'boolean')) return null
  const codes = entries.filter(({ value }) => !isPlainWords(value))
  if (!codes.length) return null
  const own = withText([], schema.description)
  const list = codes
    .filter(({ value, description }) => {
      if (isSubstantive(description, { name: spelled(value) })) return false
      if (own.some((text) => namesValue(text, value))) return false
      return !contexts.every((texts) => texts.some((text) => namesValue(text, value)))
    })
    .map(({ value }) => spelled(value))
  return { count: entries.length, list }
}

const PLAIN_WORDS = /^\p{L}{2,}(?:[ _-]\p{L}{2,})*$/u

function isPlainWords(value) {
  return typeof value === 'string' && PLAIN_WORDS.test(value)
}

// Substring search, not a Unicode RegExp per value: compiling thousands of them would dominate
// the run time.
function namesValue(text, value) {
  const needle = spelled(value).toLowerCase()
  let at = text.indexOf(needle)
  while (at >= 0) {
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + needle.length])) return true
    at = text.indexOf(needle, at + 1)
  }
  return false
}

const WORD_CHAR = /[\p{L}\p{N}_]/u

function isWordChar(char) {
  return char !== undefined && WORD_CHAR.test(char)
}

function spelled(value) {
  return typeof value === 'string' && value ? value : JSON.stringify(value)
}
