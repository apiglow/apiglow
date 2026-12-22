import {
  headerExampleSites,
  headerSchemaSite,
  parseImfFixdate,
  writtenPointer,
} from '../deprecation-headers.js'
import { placeOf } from '../locate.js'
import { internalTarget, lastToken, nodeAt } from '../ref-pointer.js'
import { isObject } from '../value-check.js'

const DATE_HEADERS = new Set(['retry-after', 'last-modified', 'expires', 'sunset'])
const RESPONSE_HEADER = /\/responses\/[^/]+\/headers\/[^/]+$/
const COMPONENT_HEADER = /^\/components\/headers\/[^/]+$/
const RFC3339_FORMATS = new Set(['date-time', 'date'])
const NUMERIC = new Set(['integer', 'number'])

export const httpDateHeaders = {
  id: 'http-date-headers',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const referencedAs = componentHeaderNames(ctx)
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Header') continue
      let names = []
      if (RESPONSE_HEADER.test(dataPath)) names = [lastToken(dataPath)]
      else if (COMPONENT_HEADER.test(dataPath)) {
        names = referencedAs.get(dataPath) ?? [lastToken(dataPath)]
      }
      const header = names.find((name) => DATE_HEADERS.has(name.toLowerCase()))
      if (header === undefined) continue
      const resolved = nodeAt(ctx.document, dataPath) ?? node
      if (!isObject(resolved)) continue
      const schema = headerSchemaSite(resolved)
      const examples = headerExampleSites(resolved)
      if (!schema && !examples.length) continue
      const delay = header.toLowerCase() === 'retry-after'
      const at = offence(schema, examples, delay)
      const target = at === null ? dataPath : writtenPointer(node, dataPath, at)
      check(at === null, {
        ...placeOf(ctx.operations, target),
        dataPath: target,
        params: { header },
      })
    }
  },
}

function componentHeaderNames(ctx) {
  const names = new Map()
  for (const { type, expected, node, dataPath } of ctx.objects) {
    if (type !== 'Reference' || expected !== 'Header' || !RESPONSE_HEADER.test(dataPath)) continue
    const target = internalTarget(node.$ref)
    if (target === null || !COMPONENT_HEADER.test(target)) continue
    const known = names.get(target)
    if (known) known.push(lastToken(dataPath))
    else names.set(target, [lastToken(dataPath)])
  }
  return names
}

function offence(site, examples, delay) {
  if (site) {
    if (RFC3339_FORMATS.has(site.schema.format)) return [...site.at, 'format']
    if (!delay && isNumericType(site.schema.type)) return [...site.at, 'type']
  }
  return examples.find(({ value }) => !isHttpDateValue(value, delay))?.at ?? null
}

function isHttpDateValue(value, delay) {
  if (typeof value === 'number') return delay && Number.isInteger(value) && value >= 0
  if (typeof value !== 'string') return true
  return parseImfFixdate(value) !== null || (delay && /^\d+$/.test(value))
}

function isNumericType(type) {
  const types = (Array.isArray(type) ? type : [type]).filter((t) => t !== 'null')
  return types.length > 0 && types.every((t) => NUMERIC.has(t))
}
