import { pointer } from '../pointer.js'
import { compilePattern } from '../schema-keywords.js'

const SAME_VALUE = ['allOf', 'oneOf', 'anyOf']
const CONDITIONAL = ['if', 'then', 'else']
const MAX_DEPTH = 16
const ANY_NAME = { test: () => true }

export const requiredPropertyDeclared = {
  id: 'required-property-declared',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const parents = composedInto(ctx.schemas)
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const names = requiredNames(schema)
      if (!names.length) continue
      const family = { names: new Set(), patterns: [] }
      const seen = new Set()
      collect(schema, family, seen, true)
      for (const { parent, all } of ancestors(schema, parents)) collect(parent, family, seen, all)
      const declarable = family.names.size > 0 || family.patterns.length > 0
      if (!declarable && schema.additionalProperties !== false) continue
      for (const { name, at } of names) {
        const declared =
          family.names.has(name) || family.patterns.some((pattern) => pattern.test(name))
        check(declared, { op, location, dataPath: `${dataPath}${at}`, params: { name } })
      }
    }
  },
}

function requiredNames(schema) {
  const names = []
  if (Array.isArray(schema.required)) {
    for (const [index, name] of schema.required.entries()) {
      if (typeof name === 'string') names.push({ name, at: pointer('required', index) })
    }
  }
  const dependent = schema.dependentRequired
  if (dependent && typeof dependent === 'object' && !Array.isArray(dependent)) {
    for (const [key, list] of Object.entries(dependent)) {
      if (!Array.isArray(list)) continue
      for (const [index, name] of list.entries()) {
        if (typeof name === 'string') {
          names.push({ name, at: pointer('dependentRequired', key, index) })
        }
      }
    }
  }
  return names
}

function composedInto(schemas) {
  const parents = new Map()
  const link = (child, parent, alternative) => {
    if (!child || typeof child !== 'object') return
    if (!parents.has(child)) parents.set(child, [])
    parents.get(child).push({ parent, alternative })
  }
  for (const { schema } of schemas) {
    for (const keyword of SAME_VALUE) {
      if (!Array.isArray(schema[keyword])) continue
      for (const member of schema[keyword]) link(member, schema, keyword !== 'allOf')
    }
    for (const keyword of CONDITIONAL) link(schema[keyword], schema, true)
    const dependent = schema.dependentSchemas
    if (dependent && typeof dependent === 'object') {
      for (const member of Object.values(dependent)) link(member, schema, false)
    }
  }
  return parents
}

function* ancestors(schema, parents) {
  const seen = new Set([schema])
  const queue = (parents.get(schema) ?? []).map(({ parent, alternative }) => ({
    parent,
    all: !alternative,
  }))
  while (queue.length) {
    const { parent, all } = queue.shift()
    if (seen.has(parent)) continue
    seen.add(parent)
    yield { parent, all }
    for (const next of parents.get(parent) ?? []) {
      queue.push({ parent: next.parent, all: all && !next.alternative })
    }
  }
}

function collect(schema, family, seen, all, depth = 0) {
  if (!schema || typeof schema !== 'object' || seen.has(schema) || depth > MAX_DEPTH) return
  seen.add(schema)
  if (typeof schema.$ref === 'string') {
    family.patterns.push(ANY_NAME)
    return
  }
  if (schema.properties && typeof schema.properties === 'object') {
    for (const name of Object.keys(schema.properties)) family.names.add(name)
  }
  if (schema.patternProperties && typeof schema.patternProperties === 'object') {
    for (const source of Object.keys(schema.patternProperties)) {
      // An invalid pattern matches every name: `pattern-valid` reports it, and matching none
      // would add a false finding.
      family.patterns.push(compilePattern(source) ?? ANY_NAME)
    }
  }
  for (const keyword of all ? SAME_VALUE : ['allOf']) {
    if (!Array.isArray(schema[keyword])) continue
    for (const member of schema[keyword]) collect(member, family, seen, all, depth + 1)
  }
  if (!all) return
  for (const keyword of CONDITIONAL) collect(schema[keyword], family, seen, all, depth + 1)
}
