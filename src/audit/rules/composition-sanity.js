import { listOf } from '../../openapi/model.js'
import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { describeValue } from '../value-check.js'

const COMPOSITIONS = ['oneOf', 'anyOf', 'allOf']

export const compositionSanity = {
  id: 'composition-sanity',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Schema') continue
      for (const keyword of COMPOSITIONS) {
        const members = node[keyword]
        if (!Array.isArray(members)) continue
        const at = `${dataPath}${pointer(keyword)}`
        if (members.length === 1 && keyword !== 'allOf' && Object.keys(node).length === 1) {
          const defect = `${keyword}: [${memberLabel(members[0])}]`
          check(false, {
            ...placeOf(ctx.operations, at),
            dataPath: at,
            params: { keyword, defect },
          })
        }
        const seen = new Set()
        for (const [index, member] of members.entries()) {
          const key = memberKey(member)
          if (key === null) continue
          if (seen.has(key)) {
            const memberAt = `${at}${pointer(index)}`
            check(false, {
              ...placeOf(ctx.operations, memberAt),
              dataPath: memberAt,
              params: { keyword, defect: `${memberLabel(member)} ×2` },
            })
          }
          seen.add(key)
        }
      }
    }
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!Array.isArray(schema.allOf)) continue
      const disjoint = disjointTypes(schema)
      if (!disjoint) continue
      check(false, {
        op,
        location,
        dataPath: `${dataPath}/allOf`,
        params: { keyword: 'allOf', defect: disjoint.join(' ∩ ') },
      })
    }
  },
}

function memberLabel(member) {
  if (member && typeof member === 'object' && typeof member.$ref === 'string') return member.$ref
  return describeValue(member)
}

function memberKey(member) {
  if (!member || typeof member !== 'object') return null
  if (typeof member.$ref === 'string' && Object.keys(member).length === 1)
    return `$ref ${member.$ref}`
  try {
    return JSON.stringify(member)
  } catch {
    return null
  }
}

function disjointTypes(schema) {
  let allowed = null
  const written = []
  for (const part of [schema, ...listOf(schema.allOf)]) {
    const types = declaredTypes(part)
    if (!types) continue
    written.push(types.size > 1 ? `(${[...types].join(' | ')})` : [...types][0])
    allowed = allowed ? intersect(allowed, types) : types
    if (!allowed.size) return written
  }
  return null
}

function intersect(a, b) {
  const both = new Set([...a].filter((type) => b.has(type)))
  if ((a.has('integer') && b.has('number')) || (a.has('number') && b.has('integer'))) {
    both.add('integer')
  }
  return both
}

function declaredTypes(schema) {
  if (!schema || typeof schema !== 'object') return null
  const types = Array.isArray(schema.type)
    ? schema.type.filter((type) => typeof type === 'string')
    : typeof schema.type === 'string'
      ? [schema.type]
      : []
  if (!types.length) return null
  if (schema.nullable === true) types.push('null')
  return new Set(types)
}
