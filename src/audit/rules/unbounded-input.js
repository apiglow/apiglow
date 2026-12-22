import { shareCredit } from '../constants.js'
import { listOf } from '../../openapi/model.js'
import { valueTypes } from '../input-shape.js'
import { lastToken } from '../ref-pointer.js'
import { isBinarySchema } from '../schema-keywords.js'
import { SCHEMA_DEPTH } from '../schema-walk.js'
import { payloadChildren, toolInputs, toolOperations } from '../tool-inputs.js'
import { isObject } from '../value-check.js'
import { abbreviate } from '../text.js'

export const unboundedInput = {
  id: 'unbounded-input',
  category: 'security',
  severity: 'info',
  run(ctx, check) {
    const verdicts = new Map()
    for (const entry of toolOperations(ctx)) {
      const sized = new Set()
      const unbounded = new Set()
      const visit = (schema, label) => {
        const verdict = verdictOf(schema, [], verdicts, 0)
        if (!verdict.sized.size) return
        sized.add(label)
        if (verdict.unbounded.size) unbounded.add(label)
      }
      const budget = { positions: POSITIONS }
      for (const input of toolInputs(entry)) {
        if (input.kind === 'body') walkValues(input.schema, input.mediaType, visit, budget)
      }
      if (!sized.size) continue
      check(shareCredit(unbounded.size, sized.size), {
        op: entry,
        params: { count: unbounded.size, names: abbreviate([...unbounded]) },
      })
    }
  },
}

const BOUNDED_FORMATS = new Set(['date', 'date-time', 'time', 'uuid', 'ipv4', 'ipv6', 'duration'])
const SIZED = ['string', 'array']

// Caps the walk per operation: every path to a shared schema is walked, so the count grows with
// paths, not schemas.
const POSITIONS = 5000

const SAME_VALUE = new Set(['allOf', 'oneOf', 'anyOf', 'then', 'else', 'dependentSchemas'])

function walkValues(root, rootLabel, visit, budget) {
  const ancestors = new Set()
  const walk = (schema, label, base, depth) => {
    if (!isObject(schema) || depth > SCHEMA_DEPTH || ancestors.has(schema)) return
    if (budget.positions <= 0) return
    budget.positions -= 1
    visit(schema, label)
    ancestors.add(schema)
    for (const part of sameValue(schema)) {
      for (const [child, path] of payloadChildren(part, '')) {
        const keyword = path.split('/')[1]
        if (SAME_VALUE.has(keyword)) continue
        if (keyword === 'properties' && saysOwnOrAllOf(child, (s) => s.readOnly === true)) continue
        const step = {
          properties: () => (base ? `${base}.${lastToken(path)}` : lastToken(path)),
          patternProperties: () => (base ? `${base}.*` : '*'),
          additionalProperties: () => (base ? `${base}.*` : '*'),
          unevaluatedProperties: () => (base ? `${base}.*` : '*'),
          items: () => `${base}[]`,
          unevaluatedItems: () => `${base}[]`,
          prefixItems: () => `${base}[${lastToken(path)}]`,
        }[keyword]
        if (!step) continue
        const childLabel = step()
        walk(child, childLabel, childLabel, depth + 1)
      }
    }
    ancestors.delete(schema)
  }
  walk(root, rootLabel, '', 0)
}

function sameValue(schema) {
  const parts = []
  const add = (part, depth) => {
    if (!isObject(part) || depth > SCHEMA_DEPTH || parts.includes(part)) return
    parts.push(part)
    for (const [member, path] of payloadChildren(part, '')) {
      if (SAME_VALUE.has(path.split('/')[1])) add(member, depth + 1)
    }
  }
  add(schema, 0)
  return parts
}

function verdictOf(schema, inherited, cache, depth) {
  const key = inherited.join()
  let byInherited = cache.get(schema)
  if (!byInherited) {
    byInherited = new Map()
    cache.set(schema, byInherited)
  }
  const cached = byInherited.get(key)
  if (cached) return cached
  const verdict = { sized: new Set(), unbounded: new Set(), bounded: new Set() }
  // Cached before the recursion: a composition cycle ends on this empty verdict.
  byInherited.set(key, verdict)
  if (depth > SCHEMA_DEPTH) return verdict
  const parts = conjunction(schema)
  if (parts.some(isBinarySchema)) return verdict
  // `valueTypes` leaves `null` out, so `type` is tested too: a `type: 'null'` branch holds no
  // string.
  const typed = parts.some((part) => part.type !== undefined || valueTypes(part).length)
  const own = typed
    ? SIZED.filter((kind) => parts.some((part) => valueTypes(part).includes(kind)))
    : inherited
  const groups = parts
    .flatMap((part) => [part.oneOf, part.anyOf])
    .filter((list) => Array.isArray(list) && list.length)
    .map((list) => list.filter(isObject).map((branch) => verdictOf(branch, own, cache, depth + 1)))
  for (const kind of SIZED) {
    const holding = groups.map((group) => group.filter((branch) => branch.sized.has(kind)))
    if (holding.some((branches) => !branches.length)) continue
    if (!own.includes(kind) && !holding.length) continue
    verdict.sized.add(kind)
    const bounded =
      parts.some((part) => bounds(part, kind)) ||
      holding.some((branches) => branches.every((branch) => branch.bounded.has(kind)))
    verdict[bounded ? 'bounded' : 'unbounded'].add(kind)
  }
  return verdict
}

function conjunction(schema) {
  const parts = []
  const add = (part, depth) => {
    if (!isObject(part) || depth > SCHEMA_DEPTH || parts.includes(part)) return
    parts.push(part)
    for (const member of listOf(part.allOf)) add(member, depth + 1)
  }
  add(schema, 0)
  return parts
}

function saysOwnOrAllOf(schema, test) {
  return conjunction(schema).some(test)
}

function bounds(schema, kind) {
  if ((Array.isArray(schema.enum) && schema.enum.length) || schema.const !== undefined) return true
  if (kind === 'array') {
    return (
      typeof schema.maxItems === 'number' ||
      (Array.isArray(schema.prefixItems) && schema.items === false)
    )
  }
  return (
    typeof schema.maxLength === 'number' ||
    BOUNDED_FORMATS.has(schema.format) ||
    (typeof schema.pattern === 'string' && boundedPattern(schema.pattern))
  )
}

function boundedPattern(pattern) {
  const groups = []
  const alternatives = []
  let inClass = false
  let start = 0
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]
    if (char === '\\') {
      i += 1
      continue
    }
    if (inClass) {
      if (char === ']') inClass = false
      continue
    }
    if (char === '[') inClass = true
    else if (char === '(') groups.push(/^\?<?[=!]/.test(pattern.slice(i + 1, i + 4)))
    else if (char === ')') groups.pop()
    else if (char === '|' && !groups.length) {
      alternatives.push(pattern.slice(start, i))
      start = i + 1
    } else if (!groups.includes(true)) {
      if (char === '*' || char === '+') return false
      if (char === '{' && /^\{\d+,\}/.test(pattern.slice(i))) return false
    }
  }
  alternatives.push(pattern.slice(start))
  return alternatives.every(anchored)
}

function anchored(alternative) {
  if (!alternative.startsWith('^') || !alternative.endsWith('$')) return false
  let escapes = 0
  for (let i = alternative.length - 2; i >= 0 && alternative[i] === '\\'; i--) escapes += 1
  return escapes % 2 === 0
}
