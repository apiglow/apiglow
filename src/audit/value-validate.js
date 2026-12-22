import { compilePattern, declaredTypes } from './schema-keywords.js'
import { isAbsoluteUri, isEmail } from './uri.js'
import { deepEqual, isObject, numericBounds, valueIsType } from './value-check.js'

const MAX_DEPTH = 32
const BUDGET = 50_000

const NONE = { checked: false, failure: null }
const PASS = { checked: true, failure: null }
const NO_EXEMPTION = new Set()

export function validateValue(value, schema, { side = null } = {}) {
  const state = { side, budget: BUDGET }
  const { checked, failure } = walk(value, schema, ROOT, 0, state, null, [], NO_EXEMPTION)
  if (!failure) return { checked, failure }
  const { keyword, at, severity } = failure
  return { checked, failure: { keyword, at, severity } }
}

export function sideOf({ op, dataPath }) {
  if (!op || op.kind === 'webhook' || op.kind === 'callback') return null
  if (!dataPath.startsWith(`${op.pointer}/`)) return 'request'
  const [segment] = dataPath.slice(op.pointer.length + 1).split('/')
  return segment === 'responses' ? 'response' : 'request'
}

const ROOT = { path: '$', level: 0 }

function walk(value, schema, at, depth, state, via, stack, exempt) {
  if (schema === false) return fail(via, at)
  if (!isObject(schema) || depth > MAX_DEPTH || state.budget <= 0) return NONE
  if (typeof schema.$ref === 'string' || stack.includes(schema)) return NONE
  state.budget -= 1
  if (value === null && schema.nullable === true) return NONE
  const exempted = isObject(value) ? exemptions(schema, state.side, exempt) : exempt
  const result = { checked: false, failure: null }
  const steps = [typeStep, constantStep, stringStep, numberStep, arrayStep, objectStep, composition]
  for (const step of steps) {
    absorb(result, step(value, schema, at, depth, state, stack, exempted))
    if (result.failure?.severity === 'error') break
  }
  return result
}

function typeStep(value, schema, at) {
  const types = declaredTypes(schema)
  if (!types?.length) return NONE
  return verdict(
    types.some((type) => valueIsType(value, type)),
    'type',
    at,
  )
}

function constantStep(value, schema, at) {
  const result = { checked: false, failure: null }
  if (Array.isArray(schema.enum) && schema.enum.length) {
    absorb(
      result,
      verdict(
        schema.enum.some((entry) => deepEqual(entry, value)),
        'enum',
        at,
      ),
    )
  }
  if (schema.const !== undefined) {
    absorb(result, verdict(deepEqual(schema.const, value), 'const', at))
  }
  return result
}

function stringStep(value, schema, at) {
  if (typeof value !== 'string') return NONE
  const result = { checked: false, failure: null }
  const { minLength, maxLength, pattern, format } = schema
  if (isCount(minLength) || isCount(maxLength)) {
    const length = codePoints(value)
    if (isCount(minLength)) absorb(result, verdict(length >= minLength, 'minLength', at))
    if (isCount(maxLength)) absorb(result, verdict(length <= maxLength, 'maxLength', at))
  }
  const regex = compilePattern(pattern)
  if (regex) absorb(result, verdict(regex.test(value), 'pattern', at))
  const formatCheck = STRING_FORMATS.get(format)
  if (formatCheck) absorb(result, verdict(formatCheck(value), 'format', at, 'warning'))
  return result
}

function numberStep(value, schema, at) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return NONE
  const result = { checked: false, failure: null }
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = numericBounds(schema)
  if (minimum !== undefined) absorb(result, verdict(value >= minimum, 'minimum', at))
  if (maximum !== undefined) absorb(result, verdict(value <= maximum, 'maximum', at))
  if (exclusiveMinimum !== undefined) {
    absorb(result, verdict(value > exclusiveMinimum, 'exclusiveMinimum', at))
  }
  if (exclusiveMaximum !== undefined) {
    absorb(result, verdict(value < exclusiveMaximum, 'exclusiveMaximum', at))
  }
  if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
    absorb(result, verdict(isMultiple(value, schema.multipleOf), 'multipleOf', at))
  }
  const range = INTEGER_FORMATS.get(schema.format)
  if (range && Number.isInteger(value)) {
    absorb(result, verdict(value >= range[0] && value <= range[1], 'format', at, 'warning'))
  }
  return result
}

function arrayStep(value, schema, at, depth, state) {
  if (!Array.isArray(value)) return NONE
  const result = { checked: false, failure: null }
  if (isCount(schema.minItems))
    absorb(result, verdict(value.length >= schema.minItems, 'minItems', at))
  if (isCount(schema.maxItems))
    absorb(result, verdict(value.length <= schema.maxItems, 'maxItems', at))
  if (schema.uniqueItems === true) {
    const twice = value.findIndex((item, index) =>
      value.slice(0, index).some((earlier) => deepEqual(earlier, item)),
    )
    absorb(result, verdict(twice < 0, 'uniqueItems', twice < 0 ? at : index(at, twice)))
  }
  const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : []
  const rest = Array.isArray(schema.items) ? undefined : schema.items
  for (const [position, item] of value.entries()) {
    if (result.failure?.severity === 'error') break
    const [sub, via] =
      position < prefix.length ? [prefix[position], 'prefixItems'] : [rest, 'items']
    if (sub === undefined) continue
    absorb(result, walk(item, sub, index(at, position), depth + 1, state, via, [], NO_EXEMPTION))
  }
  return result
}

function objectStep(value, schema, at, depth, state, _stack, exempt) {
  if (!isObject(value)) return NONE
  const result = { checked: false, failure: null }
  const keys = Object.keys(value)
  const properties = isObject(schema.properties) ? schema.properties : {}
  if (isCount(schema.minProperties)) {
    absorb(result, verdict(keys.length >= schema.minProperties, 'minProperties', at))
  }
  if (isCount(schema.maxProperties)) {
    absorb(result, verdict(keys.length <= schema.maxProperties, 'maxProperties', at))
  }
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) {
      if (typeof name !== 'string' || exempt.has(name)) continue
      absorb(result, verdict(Object.hasOwn(value, name), 'required', member(at, name)))
      if (result.failure?.severity === 'error') return result
    }
  }
  const patterns = []
  let patternsKnown = true
  if (isObject(schema.patternProperties)) {
    for (const [source, sub] of Object.entries(schema.patternProperties)) {
      const regex = compilePattern(source)
      if (regex) patterns.push([regex, sub])
      else patternsKnown = false
    }
  }
  // Beside a composition, the members' properties count as "additional": failing here would blame
  // the value for a schema bug.
  const additional = hasComposition(schema) ? undefined : schema.additionalProperties
  const closed = additional === false
  for (const key of keys) {
    const place = member(at, key)
    const declared = Object.hasOwn(properties, key)
    if (declared)
      absorb(
        result,
        walk(value[key], properties[key], place, depth + 1, state, 'properties', [], NO_EXEMPTION),
      )
    let matched = false
    for (const [regex, sub] of patterns) {
      if (!regex.test(key)) continue
      matched = true
      absorb(
        result,
        walk(value[key], sub, place, depth + 1, state, 'patternProperties', [], NO_EXEMPTION),
      )
    }
    if (!declared && !matched && patternsKnown) {
      if (closed) absorb(result, fail('additionalProperties', place))
      else if (isObject(additional)) {
        absorb(
          result,
          walk(
            value[key],
            additional,
            place,
            depth + 1,
            state,
            'additionalProperties',
            [],
            NO_EXEMPTION,
          ),
        )
      }
    }
    if (result.failure?.severity === 'error') break
  }
  return result
}

function composition(value, schema, at, depth, state, stack, exempt) {
  const result = { checked: false, failure: null }
  const inner = [...stack, schema]
  if (Array.isArray(schema.allOf)) {
    for (const member of schema.allOf) {
      absorb(result, walk(value, member, at, depth + 1, state, 'allOf', inner, exempt))
      if (result.failure?.severity === 'error') return result
    }
  }
  for (const keyword of ['oneOf', 'anyOf']) {
    const branches = schema[keyword]
    if (!Array.isArray(branches) || !branches.length) continue
    const outcomes = branches.map((branch) =>
      walk(value, branch, at, depth + 1, state, keyword, inner, exempt),
    )
    if (outcomes.every((outcome) => outcome.failure)) {
      const failures = outcomes.map((outcome) => outcome.failure)
      const severity = failures.some((failure) => failure.severity === 'warning')
        ? 'warning'
        : 'error'
      const candidates = failures.filter((failure) => failure.severity === severity)
      const reach = Math.max(...candidates.map((failure) => failure.level))
      const furthest = candidates.filter((failure) => failure.level === reach)
      const reported =
        reach > at.level && furthest.length === 1
          ? furthest[0]
          : { keyword, at: at.path, level: at.level }
      absorb(result, { checked: true, failure: { ...reported, severity } })
    } else if (outcomes.some((outcome) => outcome.checked && !outcome.failure)) {
      absorb(result, PASS)
    }
  }
  return result
}

function exemptions(schema, side, inherited) {
  const names = new Set(inherited)
  const seen = new Set()
  const visit = (node, level) => {
    if (!isObject(node) || seen.has(node) || level > MAX_DEPTH) return
    seen.add(node)
    if (isObject(node.properties)) {
      for (const [name, property] of Object.entries(node.properties)) {
        if (!owes(property, side)) names.add(name)
      }
    }
    if (Array.isArray(node.allOf)) for (const member of node.allOf) visit(member, level + 1)
  }
  visit(schema, 0)
  return names.size ? names : NO_EXEMPTION
}

function owes(property, side) {
  if (!isObject(property)) return true
  if (property.readOnly === true && side !== 'response') return false
  if (property.writeOnly === true && side !== 'request') return false
  return true
}

function hasComposition(schema) {
  return ['allOf', 'oneOf', 'anyOf'].some((keyword) => Array.isArray(schema[keyword]))
}

function absorb(into, outcome) {
  if (outcome.checked) into.checked = true
  const { failure } = outcome
  if (!failure) return
  if (!into.failure || (into.failure.severity === 'warning' && failure.severity === 'error')) {
    into.failure = failure
  }
}

function verdict(passed, keyword, at, severity = 'error') {
  return passed ? PASS : fail(keyword, at, severity)
}

function fail(keyword, at, severity = 'error') {
  return { checked: true, failure: { keyword, at: at.path, level: at.level, severity } }
}

function member(at, key) {
  const path = /^[A-Za-z_$][\w$]*$/.test(key)
    ? `${at.path}.${key}`
    : `${at.path}[${JSON.stringify(key)}]`
  return { path, level: at.level + 1 }
}

function index(at, position) {
  return { path: `${at.path}[${position}]`, level: at.level + 1 }
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0
}

function codePoints(text) {
  let count = 0
  for (const _ of text) count += 1
  return count
}

// Tolerates the division's rounding error (`0.3 / 0.1`), a few ulps: a looser tolerance would
// pass `1e9 + 0.5` as a multiple of 1.
function isMultiple(value, divisor) {
  const quotient = value / divisor
  if (!Number.isFinite(quotient)) return true
  return (
    Math.abs(quotient - Math.round(quotient)) <=
    Math.max(1e-9, 8 * Number.EPSILON * Math.abs(quotient))
  )
}

const FULL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const FULL_TIME = /^([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?([Zz]|[+-]([01]\d|2[0-3]):[0-5]\d)$/

function isDate(text) {
  const match = FULL_DATE.exec(text)
  if (!match) return false
  const [, year, month, day] = match.map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return day <= days
}

const OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)'
const IPV4 = new RegExp(`^${OCTET}(\\.${OCTET}){3}$`)

function isIpv6(text) {
  if (!text.includes(':') || !/^[\da-fA-F:.]+$/.test(text)) return false
  try {
    new URL(`http://[${text}]/`)
    return true
  } catch {
    return false
  }
}

const STRING_FORMATS = new Map([
  ['date', isDate],
  [
    'date-time',
    (text) => {
      const at = text.search(/[Tt]/)
      return at > 0 && isDate(text.slice(0, at)) && FULL_TIME.test(text.slice(at + 1))
    },
  ],
  ['time', (text) => FULL_TIME.test(text)],
  ['uuid', (text) => /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(text)],
  ['ipv4', (text) => IPV4.test(text)],
  ['ipv6', isIpv6],
  ['email', isEmail],
  ['uri', isAbsoluteUri],
])

const INTEGER_FORMATS = new Map([
  ['int32', [-(2 ** 31), 2 ** 31 - 1]],
  ['int64', [-(2 ** 63), 2 ** 63 - 1]],
])
