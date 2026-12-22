import { bodyKind, isFieldsKind, mediaEssence } from '../openapi/body-kind.js'
import { normalizeScenario } from '../scenarios/model.js'
import { unescapePointerToken } from '../scenarios/pointer.js'

export function isArazzoDocument(value) {
  return !!value && typeof value === 'object' && typeof value.arazzo === 'string'
}

export function parseArazzo(doc, { ops = [], source = 'local', id = null } = {}) {
  if (!isArazzoDocument(doc)) {
    return { scenarios: [], warnings: [], errors: [{ code: 'arazzo-invalid' }] }
  }
  const warnings = []
  const version = doc.arazzo.trim()
  if (!/^1\.[01](\.|$)/.test(version)) {
    warnings.push({ code: 'arazzo-version-unknown', version: version || '—' })
  }
  const workflows = Array.isArray(doc.workflows) ? doc.workflows : []
  if (!workflows.length) {
    return { scenarios: [], warnings, errors: [{ code: 'arazzo-no-workflow' }] }
  }
  const index = buildIndex(ops)
  const sources = Array.isArray(doc.sourceDescriptions) ? doc.sourceDescriptions.length : 0
  const documentTitle = workflows.length > 1 ? asText(doc.info?.title) : ''
  const components = isPlainObject(doc.components?.parameters) ? doc.components.parameters : {}
  const scenarios = []
  workflows.forEach((workflow, position) => {
    const built = buildWorkflow(workflow, index, position, { sources, documentTitle, components })
    warnings.push(...built.warnings)
    const { scenario, errors } = normalizeScenario(built.raw, {
      source,
      id: id ? id(asText(workflow?.workflowId), position) : null,
    })
    if (!scenario) {
      warnings.push({ code: 'arazzo-workflow-rejected', name: built.raw.name })
      return
    }
    for (const error of errors) {
      warnings.push({ code: 'arazzo-step-rejected', reason: error.code, index: error.index })
    }
    scenarios.push(scenario)
  })
  if (!scenarios.length)
    return { scenarios: [], warnings, errors: [{ code: 'arazzo-no-workflow' }] }
  return { scenarios, warnings, errors: [] }
}

function buildWorkflow(
  workflow,
  index,
  position,
  { sources = 0, documentTitle = '', components = {} } = {},
) {
  const warnings = []
  const context = {
    index,
    sources,
    components,
    seenSteps: new Set(),
    workflowParameters: Array.isArray(workflow?.parameters) ? workflow.parameters : [],
    inputs: inputNames(workflow?.inputs),
    warn: (code, detail = {}) => warnings.push({ code, ...detail }),
  }
  if (workflow?.dependsOn) context.warn('arazzo-depends-on')
  if (workflow?.outputs) context.warn('arazzo-workflow-outputs')
  if (workflow?.successActions || workflow?.failureActions) context.warn('arazzo-workflow-actions')

  const steps = []
  for (const step of Array.isArray(workflow?.steps) ? workflow.steps : []) {
    const built = buildStep(step, context)
    if (built) steps.push(built)
  }
  const name =
    asText(workflow?.summary) || asText(workflow?.workflowId) || `Workflow ${position + 1}`
  return {
    raw: {
      name: documentTitle ? `${documentTitle} — ${name}` : name,
      description: asText(workflow?.description),
      inputs: inputDefaults(workflow?.inputs, context.inputs),
      steps,
    },
    warnings,
  }
}

function inputNames(inputs) {
  const names = new Map()
  const properties = isPlainObject(inputs?.properties) ? inputs.properties : {}
  for (const [name, schema] of Object.entries(properties)) {
    const original = asText(schema?.description)
    if (original && original !== name && safeName(original) === name) names.set(name, original)
  }
  return names
}

function inputDefaults(inputs, names) {
  const defaults = {}
  const properties = isPlainObject(inputs?.properties) ? inputs.properties : {}
  for (const [name, schema] of Object.entries(properties)) {
    if (schema?.default === undefined) continue
    defaults[names.get(name) ?? name] = schema.default
  }
  return defaults
}

const ASYNC_ACTIONS = new Set(['send', 'receive'])

function buildStep(step, context) {
  if (!isPlainObject(step)) {
    context.warn('arazzo-step-invalid')
    return null
  }
  const stepId = asText(step.stepId)
  if (step.workflowId && !step.operationId && !step.operationPath) {
    context.warn('arazzo-step-workflow', { stepId, workflowId: asText(step.workflowId) })
    return null
  }
  if (step.channelPath || ASYNC_ACTIONS.has(asText(step.action))) {
    context.warn('arazzo-step-asyncapi', {
      stepId,
      channel: asText(step.channelPath),
      action: asText(step.action),
    })
    return null
  }
  const resolved = resolveOperation(step, context, stepId)
  if (!resolved) return null
  if (step.onSuccess || step.onFailure) context.warn('arazzo-step-actions', { stepId })
  const unmet = (Array.isArray(step.dependsOn) ? step.dependsOn : [asText(step.dependsOn)])
    .filter((id) => asText(id))
    .filter((id) => !context.seenSteps.has(asText(id)))
  if (unmet.length) context.warn('arazzo-step-depends-on', { stepId, unmet })
  if (stepId) context.seenSteps.add(stepId)

  return {
    opId: resolved.opId,
    note: asText(step.description),
    request: {
      ...buildParameters(step, context, stepId),
      ...buildBody(step, resolved.op, context, stepId),
    },
    expect: buildExpect(step, context, stepId),
    extract: buildExtract(step, context, stepId),
    timeout: step.timeout,
  }
}

function resolveOperation(step, context, stepId) {
  const raw = asText(step.operationId)
  const operationId = sourceRelative(raw)
  if (context.sources > 1 && operationId !== raw) {
    context.warn('arazzo-source-ambiguous', { stepId, source: sourceName(raw) })
  }
  if (operationId) {
    const op = context.index.byOperationId.get(operationId) ?? null
    if (!op) context.warn('arazzo-operation-unknown', { stepId, operationId })
    return { opId: op?.id ?? operationId, op }
  }
  const path = asText(step.operationPath)
  if (path) {
    const route = decodeOperationPath(path)
    if (!route) {
      context.warn('arazzo-operation-path-invalid', { stepId, operationPath: path })
      return null
    }
    const op = context.index.byRoute.get(routeKey(route.method, route.path)) ?? null
    if (!op) {
      context.warn('arazzo-operation-unknown', {
        stepId,
        operationId: routeKey(route.method, route.path),
      })
      return null
    }
    return { opId: op.id, op }
  }
  context.warn('arazzo-step-no-operation', { stepId })
  return null
}

function decodeOperationPath(raw) {
  const hash = raw.indexOf('#')
  if (hash < 0) return null
  const segments = raw.slice(hash + 1).split('/')
  if (segments.length !== 4 || segments[0] !== '' || unescapeToken(segments[1]) !== 'paths') {
    return null
  }
  return { path: unescapeToken(segments[2]), method: unescapeToken(segments[3]).toUpperCase() }
}

function unescapeToken(token) {
  let decoded = token
  try {
    decoded = decodeURIComponent(token)
  } catch {
    // Stray `%`: the token is read literally.
  }
  return unescapePointerToken(decoded)
}

function buildParameters(step, context, stepId) {
  const request = { path: {}, query: {}, cookie: {}, headers: [] }
  let queryString = null
  let queryStringLevel = null
  const declared = [
    ...(Array.isArray(context.workflowParameters) ? context.workflowParameters : []).map(
      (parameter) => ({ parameter, level: 'workflow' }),
    ),
    ...(Array.isArray(step.parameters) ? step.parameters : []).map((parameter) => ({
      parameter,
      level: 'step',
    })),
  ]
  for (const { parameter: declaredParameter, level } of declared) {
    const parameter = resolveReusable(declaredParameter, context, stepId)
    if (!parameter) continue
    const name = asText(parameter?.name)
    if (!name) {
      context.warn('arazzo-parameter-invalid', { stepId })
      continue
    }
    const value = toTemplate(parameter.value, context, stepId)
    const where = asText(parameter.in).toLowerCase()
    if (where === 'header') {
      const at = request.headers.findIndex(
        (header) => header.name.toLowerCase() === name.toLowerCase(),
      )
      const header = { name, value: String(value ?? '') }
      if (at < 0) request.headers.push(header)
      else request.headers[at] = header
    } else if (where === 'querystring') {
      if (queryString !== null && queryStringLevel === level) {
        context.warn('arazzo-querystring-extra', { stepId, name })
      } else {
        queryString = String(value ?? '')
        queryStringLevel = level
      }
    } else if (where === 'path' || where === 'query' || where === 'cookie')
      request[where][name] = value
    else context.warn('arazzo-parameter-in', { stepId, name, in: where || '—' })
  }
  return queryString === null ? request : { ...request, queryString }
}

const COMPONENT_PARAMETER_RE = /^\$components\.parameters\.(.+)$/

function resolveReusable(parameter, context, stepId) {
  if (!isPlainObject(parameter) || !parameter.reference) return parameter
  const reference = asText(parameter.reference)
  const key = COMPONENT_PARAMETER_RE.exec(reference)?.[1]
  const target = key ? context.components?.[key] : undefined
  if (!isPlainObject(target)) {
    context.warn(key ? 'arazzo-reference-unknown' : 'arazzo-parameter-reference', {
      stepId,
      reference,
    })
    return null
  }
  if (target.reference) {
    context.warn('arazzo-reference-unknown', { stepId, reference })
    return null
  }
  return parameter.value === undefined ? target : { ...target, value: parameter.value }
}

function buildBody(step, op, context, stepId) {
  const requestBody = step.requestBody
  if (!isPlainObject(requestBody)) return {}
  if (requestBody.replacements) {
    context.warn('arazzo-replacements', { stepId })
  }
  const contentType = asText(requestBody.contentType)
  const contents = op?.requestBody?.contents ?? []
  let mediaTypeIndex = contentType
    ? contents.findIndex((entry) => mediaEssence(entry.mediaType) === mediaEssence(contentType))
    : -1
  if (contentType && mediaTypeIndex < 0 && contents.length) {
    context.warn('arazzo-content-type-unknown', { stepId, contentType })
  }
  if (mediaTypeIndex < 0) mediaTypeIndex = 0
  const payload = requestBody.payload
  if (payload === undefined) return { mediaTypeIndex }
  if (isPlainObject(payload) && isSelectorObject(payload)) {
    context.warn('arazzo-selector-unsupported', { stepId, type: selectorType(payload) })
    return { mediaTypeIndex }
  }

  const content = contents[mediaTypeIndex] ?? (contentType ? { mediaType: contentType } : null)
  if (content && isFieldsKind(bodyKind(content)) && isPlainObject(payload)) {
    return {
      mediaTypeIndex,
      formFields: Object.entries(payload).map(([name, value]) =>
        formField(name, value, context, stepId),
      ),
    }
  }
  if (typeof payload === 'string') {
    return { mediaTypeIndex, body: String(toTemplate(payload, context, stepId)) }
  }
  return { mediaTypeIndex, body: JSON.stringify(toTemplate(payload, context, stepId), null, 2) }
}

// The Arazzo export writes `@name` where a file was.
function formField(name, value, context, stepId) {
  if (typeof value === 'string' && value.startsWith('@')) {
    return { name, value: '', fileName: value.slice(1) }
  }
  const templated = toTemplate(value, context, stepId)
  if (templated !== null && typeof templated === 'object') {
    return { name, value: JSON.stringify(templated) }
  }
  return { name, value: String(templated ?? '') }
}

function buildExtract(step, context, stepId) {
  const extract = []
  for (const [name, declared] of Object.entries(isPlainObject(step.outputs) ? step.outputs : {})) {
    const source = isPlainObject(declared)
      ? selectorSource(declared, context, stepId, name)
      : expressionSource(declared, context, stepId, name)
    if (source) extract.push({ name, ...source })
  }
  return extract
}

function expressionSource(declared, context, stepId, name) {
  const expression = asText(declared)
  const source = responseSource(expression)
  if (!source) context.warn('arazzo-output-unsupported', { stepId, name, expression })
  return source
}

function selectorSource(selector, context, stepId, name) {
  const type = asText(selector.type).toLowerCase()
  if (type !== 'jsonpointer' && type !== 'jsonpath') {
    context.warn('arazzo-output-type', { stepId, name, type: type || '—' })
    return null
  }
  const expression = asText(selector.context)
  const base = responseSource(expression)
  if (base?.source !== 'body') {
    context.warn('arazzo-output-unsupported', { stepId, name, expression })
    return null
  }
  if (type === 'jsonpath') {
    if (base.pointer) {
      context.warn('arazzo-output-unsupported', { stepId, name, expression })
      return null
    }
    return { source: 'body', query: asText(selector.selector) }
  }
  return { source: 'body', pointer: `${base.pointer}${asText(selector.selector)}` }
}

const RESPONSE_BODY_RE = /^\$response\.body(?:#(.*))?$/
const RESPONSE_HEADER_RE = /^\$response\.header\.(.+)$/

function responseSource(expression) {
  const body = RESPONSE_BODY_RE.exec(expression)
  if (body) return { source: 'body', pointer: body[1] ?? '' }
  const header = RESPONSE_HEADER_RE.exec(expression)
  if (header) return { source: 'header', pointer: header[1] }
  return null
}

const STATUS_EQUALS_RE = /^\$statusCode\s*==\s*(\d{3})$/
const STATUS_RANGE_RE = /^\$statusCode\s*>=\s*(\d{3})\s*&&\s*\$statusCode\s*<=\s*(\d{3})$/
const BODY_CONDITION_RE = /^\$response\.body(#[^\s=!<>]*)?\s*(?:(==|!=)\s*(.+))?$/

function buildExpect(step, context, stepId) {
  let status
  const assertions = []
  for (const criterion of Array.isArray(step.successCriteria) ? step.successCriteria : []) {
    const condition = typeof criterion === 'string' ? criterion : asText(criterion?.condition)
    const type = criterionType(criterion)
    if (type === 'jsonpath') {
      const assertion = jsonPathAssertion(criterion, condition, context, stepId)
      if (assertion) assertions.push(assertion)
      continue
    }
    if (type === 'regex') {
      const assertion = regexAssertion(criterion, condition, context, stepId)
      if (assertion) assertions.push(assertion)
      continue
    }
    if (type && type !== 'simple') {
      context.warn('arazzo-criterion-type', { stepId, type, condition })
      continue
    }
    if (isPlainObject(criterion) && criterion.context) {
      context.warn('arazzo-criterion-context', { stepId, condition })
      continue
    }
    const parsed = parseCondition(condition)
    if (!parsed) {
      context.warn('arazzo-criterion-unsupported', { stepId, condition })
      continue
    }
    if (parsed.status !== undefined) {
      // `2xx` is the default verdict: storing it would break the export/import round trip.
      if (parsed.status === '2xx') continue
      if (status === undefined) status = parsed.status
      else context.warn('arazzo-criterion-status-extra', { stepId, condition })
      continue
    }
    assertions.push(parsed.assertion)
  }
  if (status === undefined && !assertions.length) return null
  return { status, assertions }
}

function jsonPathAssertion(criterion, condition, context, stepId) {
  if (!condition) {
    context.warn('arazzo-criterion-unsupported', { stepId, condition })
    return null
  }
  const expression = asText(criterion.context)
  const source = responseSource(expression)
  if (source?.source !== 'body' || source.pointer) {
    context.warn('arazzo-criterion-context', { stepId, condition, context: expression || '—' })
    return null
  }
  return { op: 'matches', query: condition }
}

function regexAssertion(criterion, condition, context, stepId) {
  const expression = asText(criterion.context)
  const source = responseSource(expression)
  if (source?.source !== 'body' || !source.pointer) {
    context.warn('arazzo-criterion-context', { stepId, condition, context: expression || '—' })
    return null
  }
  // Not trimmed: spaces are significant in a pattern.
  const pattern = typeof criterion.condition === 'string' ? criterion.condition : ''
  if (!pattern) {
    context.warn('arazzo-criterion-unsupported', { stepId, condition })
    return null
  }
  return { pointer: source.pointer, op: 'regex', value: pattern }
}

function criterionType(criterion) {
  if (!isPlainObject(criterion)) return ''
  return typeof criterion.type === 'string' ? criterion.type : asText(criterion.type?.type)
}

function parseCondition(condition) {
  const source = condition.trim()
  if (!source) return null
  const equals = STATUS_EQUALS_RE.exec(source)
  if (equals) return { status: Number(equals[1]) }
  const range = STATUS_RANGE_RE.exec(source)
  if (range) {
    const min = Number(range[1])
    const max = Number(range[2])
    if (min % 100 === 0 && max === min + 99) return { status: `${min / 100}xx` }
    return null
  }
  const body = BODY_CONDITION_RE.exec(source)
  if (!body) return null
  const [, fragment, operator, literal] = body
  const pointer = fragment ? fragment.slice(1) : ''
  if (!pointer) return null
  if (!operator) return { assertion: { pointer, op: 'exists' } }
  const value = parseLiteral(literal)
  // `!= null` is how the Arazzo export writes `exists`.
  if (operator === '!=') return value === null ? { assertion: { pointer, op: 'exists' } } : null
  if (value === undefined || value === null) return null
  return { assertion: { pointer, op: 'equals', value: String(value) } }
}

function parseLiteral(raw) {
  const source = raw.trim()
  if ((source[0] === "'" || source[0] === '"') && source[source.length - 1] === source[0]) {
    return source.slice(1, -1).replace(/\\(['"])/g, '$1')
  }
  if (source === 'null') return null
  if (source === 'true' || source === 'false') return source
  if (/^-?\d+(\.\d+)?$/.test(source)) return source
  return undefined
}

const INPUT_RE = /^\$inputs\.([\w.-]+)$/
const STEP_OUTPUT_RE = /^\$steps\.([\w.-]+)\.outputs\.([\w.-]+)$/
const EMBEDDED_RE = /\{(\$[^{}]+)\}/g

function toTemplate(value, context, stepId) {
  if (Array.isArray(value)) return value.map((item) => toTemplate(item, context, stepId))
  if (isPlainObject(value)) {
    if (isSelectorObject(value)) {
      context.warn('arazzo-selector-unsupported', { stepId, type: selectorType(value) })
      return ''
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toTemplate(item, context, stepId)]),
    )
  }
  if (typeof value !== 'string') return value
  if (value.startsWith('$')) {
    const name = variableName(value, context)
    if (name) return `{{${name}}}`
    context.warn('arazzo-expression-unsupported', { stepId, expression: value })
    return value
  }
  return value.replace(EMBEDDED_RE, (whole, expression) => {
    const name = variableName(expression, context)
    if (name) return `{{${name}}}`
    context.warn('arazzo-expression-unsupported', { stepId, expression })
    return whole
  })
}

// `type` is mandatory in the spec but not required here: a selector without it would be sent as
// data.
function isSelectorObject(value) {
  return typeof value.context === 'string' && typeof value.selector === 'string'
}

function selectorType(selector) {
  const type = typeof selector.type === 'string' ? selector.type : asText(selector.type?.type)
  return type || '—'
}

function variableName(expression, context) {
  const input = INPUT_RE.exec(expression)
  if (input) return context.inputs.get(input[1]) ?? input[1]
  const output = STEP_OUTPUT_RE.exec(expression)
  if (output) return output[2]
  return null
}

function buildIndex(ops) {
  const byOperationId = new Map()
  const byRoute = new Map()
  for (const op of ops ?? []) {
    if (op?.operationId && !byOperationId.has(op.operationId)) byOperationId.set(op.operationId, op)
    const key = routeKey(op?.method, op?.path)
    if (key && !byRoute.has(key)) byRoute.set(key, op)
  }
  return { byOperationId, byRoute }
}

function routeKey(method, path) {
  if (!method || !path) return ''
  return `${String(method).toUpperCase()} ${path}`
}

function sourceRelative(operationId) {
  const match = SOURCE_PREFIX_RE.exec(operationId)
  return match ? match[2] : operationId
}

function sourceName(operationId) {
  return SOURCE_PREFIX_RE.exec(operationId)?.[1] ?? ''
}

// Source names exclude the dot: allowing it would split `$sourceDescriptions.api.get.Pet` after
// `api.get`.
const SOURCE_PREFIX_RE = /^\$sourceDescriptions\.([\w-]+)\.(.+)$/

function safeName(name) {
  return String(name ?? '').replace(/[^A-Za-z0-9_-]+/g, '_')
}

function asText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
