import { listOf, operationKey, pathItemOperations, webhookKey } from '../openapi/model.js'
import { isSupportedOpenapi, NEWEST_OPENAPI } from '../openapi/versions.js'
import { auditProfile, severityResolver } from './config.js'
import { CATEGORIES, SEVERITIES, SEVERITY_WEIGHT, gradeFor } from './constants.js'
import { walkObjects } from './openapi-objects.js'
import { pointer } from './pointer.js'
import { RULES } from './rules/index.js'
import { collectSchemas } from './schema-walk.js'

export function auditSchema(input, rules = RULES) {
  const run = auditRun(input, rules)
  let step = run.next()
  while (!step.done) step = run.next()
  return step.value
}

export function* auditRun(input, rules = RULES) {
  const ctx = createAuditContext(input)
  if (!ctx.mapping) rules = rules.filter((rule) => rule.file)
  const severityFor = severityResolver(input.config)
  yield
  // Runs the lazy source walk, slow on a large document, in a step of its own rather than inside
  // the first rule reading it.
  void ctx.objects
  yield
  const categories = []
  const counts = { error: 0, warning: 0, info: 0, total: 0 }
  for (const id of CATEGORIES) {
    const category = yield* runCategory(
      id,
      rules.filter((rule) => rule.category === id),
      ctx,
      severityFor,
    )
    if (!category) continue
    categories.push(category)
    for (const severity of SEVERITIES) counts[severity] += category.counts[severity]
    counts.total += category.findings.length
  }
  const score = categories.length
    ? Math.round(categories.reduce((sum, c) => sum + c.score, 0) / categories.length)
    : null
  return {
    openapi: typeof ctx.document.openapi === 'string' ? ctx.document.openapi : '',
    api: apiIdentity(ctx.document.info),
    scope: auditScope(ctx),
    score,
    grade: score === null ? null : gradeFor(score),
    profile: auditProfile(input.config),
    counts,
    categories,
  }
}

function apiIdentity(info) {
  const object = (value) => (value && typeof value === 'object' ? value : null)
  return {
    title: typeof info?.title === 'string' ? info.title : '',
    version: typeof info?.version === 'string' ? info.version : '',
    contact: object(info?.contact),
    license: object(info?.license),
  }
}

function auditScope(ctx) {
  return {
    operations: ctx.operations.filter((entry) => entry.kind === 'operation').length,
    groups: countTags(ctx),
    webhooks: ctx.operations.filter((entry) => entry.kind === 'webhook').length,
    securitySchemes: Object.keys(ctx.document.components?.securitySchemes ?? {}).length,
    schemas: ctx.schemas.length,
  }
}

function countTags(ctx) {
  const labels = new Set()
  const tags = new Set()
  for (const tag of listOf(ctx.document.tags)) {
    if (typeof tag?.name !== 'string') continue
    if (typeof tag.kind === 'string' && tag.kind && tag.kind !== 'nav') labels.add(tag.name)
    else tags.add(tag.name)
  }
  for (const entry of ctx.operations) {
    if (entry.kind !== 'operation') continue
    for (const tag of listOf(entry.op.tags))
      if (typeof tag === 'string' && !labels.has(tag)) tags.add(tag)
  }
  return tags.size
}

export function runRule(rule, ctx, severityAt = (_dataPath, own) => own) {
  const findings = []
  let checks = 0
  let weight = 0
  let passedWeight = 0
  const check = (passed, target = {}) => {
    const severity = severityAt(dataPathOf(target), target.severity ?? rule.severity)
    if (!severity) return
    const credit = typeof passed === 'number' ? Math.max(0, Math.min(1, passed)) : passed ? 1 : 0
    checks += 1
    weight += SEVERITY_WEIGHT[severity]
    passedWeight += SEVERITY_WEIGHT[severity] * credit
    if (credit < 1) findings.push({ ...buildFinding(rule, target), severity })
  }
  rule.run(ctx, check)
  return { checks, weight, passedWeight, findings }
}

export function createAuditContext({ source, document, model, problems = [] }) {
  const content = source
  const mapping = isMapping(source) && isMapping(document)
  if (!mapping) {
    source = {}
    document = {}
  }
  const routable = new Set(
    [...(model?.operations ?? []), ...(model?.webhooks ?? [])].map((op) => op.id),
  )
  const operations = collectOperations(document, routable)
  const version = parseVersion(document.openapi)
  let objects = null
  return {
    source,
    document,
    model,
    content,
    mapping,
    problems,
    version,
    operations,
    schemas: collectSchemas(document, operations),
    get objects() {
      objects ??= walkObjects(source, document, version.minor)
      return objects
    },
  }
}

function* runCategory(id, rules, ctx, severityFor) {
  const findings = []
  let checks = 0
  let weighted = 0
  let weightedPassed = 0
  for (const rule of rules) {
    const severityAt = severityFor(rule)
    if (!severityAt) continue
    const result = runRule(rule, ctx, severityAt)
    checks += result.checks
    weighted += result.weight
    weightedPassed += result.passedWeight
    findings.push(...result.findings)
    yield
  }
  if (!weighted) return null
  findings.sort(compareFindings)
  const counts = { error: 0, warning: 0, info: 0 }
  for (const finding of findings) counts[finding.severity] += 1
  return { id, score: Math.round((100 * weightedPassed) / weighted), checks, findings, counts }
}

function compareFindings(a, b) {
  const severity = SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)
  if (severity) return severity
  if (a.ruleId !== b.ruleId) return a.ruleId < b.ruleId ? -1 : 1
  if (a.dataPath !== b.dataPath) return a.dataPath < b.dataPath ? -1 : 1
  return 0
}

function buildFinding(rule, { op = null, location, dataPath, params }) {
  const finding = {
    ruleId: rule.id,
    severity: rule.severity,
    category: rule.category,
    location: location ?? (op ? operationLocation(op) : ''),
    opRef: op && !op.hidden ? op.key : null,
    dataPath: dataPathOf({ op, dataPath }),
    params: params ?? {},
  }
  if (op?.hidden) finding.hidden = true
  return finding
}

function dataPathOf({ op, dataPath }) {
  return dataPath ?? op?.pointer ?? ''
}

function operationLocation(op) {
  const target = `${op.method.toUpperCase()} ${op.path}`
  return op.callback ? `${op.callback} · ${target}` : target
}

function parseVersion(raw) {
  const text = isSupportedOpenapi(raw) ? raw : NEWEST_OPENAPI
  const [major, minor] = text.split('.')
  return { raw: text, major: Number(major), minor: Number(minor) }
}

function isMapping(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function collectOperations(document, routable) {
  const entries = []
  const sections = [
    { kind: 'operation', container: document.paths, root: 'paths', keyOf: operationKey },
    { kind: 'webhook', container: document.webhooks, root: 'webhooks', keyOf: webhookKey },
  ]
  for (const { kind, container, root, keyOf } of sections) {
    for (const [path, pathItem] of Object.entries(container ?? {})) {
      if (!pathItem || typeof pathItem !== 'object') continue
      const base = pointer(root, path)
      for (const [method, op] of pathItemOperations(pathItem)) {
        const key = keyOf(path, method, op)
        const opPointer = `${base}${operationSegment(pathItem, method, op)}`
        const entry = {
          kind,
          key,
          method,
          path,
          op,
          pathItem,
          pointer: opPointer,
          hidden: !routable.has(key),
          parameters: mergeParameters(pathItem, op, base, opPointer),
        }
        entries.push(entry, ...callbackOperations(entry))
      }
    }
  }
  return entries
}

// One level deep on purpose: a dereferenced circular `$ref` makes callbacks of callbacks
// infinite.
function* callbackOperations(parent) {
  for (const [name, expressions] of Object.entries(parent.op.callbacks ?? {})) {
    if (!expressions || typeof expressions !== 'object') continue
    for (const [expression, pathItem] of Object.entries(expressions)) {
      if (!pathItem || typeof pathItem !== 'object') continue
      const base = `${parent.pointer}${pointer('callbacks', name, expression)}`
      for (const [method, op] of pathItemOperations(pathItem)) {
        const opPointer = `${base}${operationSegment(pathItem, method, op)}`
        yield {
          kind: 'callback',
          key: parent.key,
          method,
          path: expression,
          callback: name,
          op,
          pathItem,
          pointer: opPointer,
          hidden: parent.hidden,
          parameters: mergeParameters(pathItem, op, base, opPointer),
        }
      }
    }
  }
}

function operationSegment(pathItem, method, op) {
  if (pathItem[method] === op) return pointer(method)
  const additional = pathItem.additionalOperations ?? {}
  const name = Object.keys(additional).find((key) => additional[key] === op)
  return pointer('additionalOperations', name)
}

function mergeParameters(pathItem, op, base, opPointer) {
  const merged = []
  const add = (param, dataPath) => {
    if (!param || typeof param !== 'object') return
    const at = merged.findIndex((e) => e.param.name === param.name && e.param.in === param.in)
    if (at >= 0) merged[at] = { param, dataPath }
    else merged.push({ param, dataPath })
  }
  for (const [index, param] of listOf(pathItem.parameters).entries()) {
    add(param, `${base}${pointer('parameters', index)}`)
  }
  for (const [index, param] of listOf(op.parameters).entries()) {
    add(param, `${opPointer}${pointer('parameters', index)}`)
  }
  return merged
}
