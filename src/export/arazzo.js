import { replaceVariables } from '../env/interpolate.js'
import { slugify } from '../openapi/model.js'
import { activeAssertions, statusRange } from '../scenarios/evaluate.js'
import { pointerFrom } from '../scenarios/pointer.js'

export const ARAZZO_VERSION = '1.1.0'

export function toArazzo(scenario, { ops = [], sourceUrl = '', sourceName = 'openapi' } = {}) {
  const opsById = new Map((ops ?? []).map((op) => [op.id, op]))
  const source = safeName(sourceName) || 'openapi'
  const expressions = new Map()
  const inputs = new Map()
  const usedStepIds = new Set()

  const expressionFor = (name) => {
    const known = expressions.get(name)
    if (known) return known
    const inputName = safeName(name)
    inputs.set(inputName, name)
    const expression = `$inputs.${inputName}`
    expressions.set(name, expression)
    return expression
  }

  const steps = (scenario?.steps ?? []).map((step, index) => {
    const op = opsById.get(step.opId) ?? null
    const stepId = uniqueStepId(usedStepIds, op, step, index)
    const request = step.request ?? {}
    const parameters = [
      ...Object.entries(request.path ?? {}).map(([name, value]) =>
        param(name, 'path', value, expressionFor),
      ),
      ...Object.entries(request.query ?? {}).map(([name, value]) =>
        param(name, 'query', value, expressionFor),
      ),
      ...Object.entries(request.cookie ?? {}).map(([name, value]) =>
        param(name, 'cookie', value, expressionFor),
      ),
      ...(request.headers ?? []).map((row) => param(row.name, 'header', row.value, expressionFor)),
      ...queryStringParam(op, request, expressionFor),
    ]
    const out = {
      stepId,
      ...(step.note ? { description: step.note } : {}),
      ...operationRef(op, step, source),
      ...(parameters.length ? { parameters } : {}),
      ...requestBody(op, request, expressionFor),
      ...(step.timeout ? { timeout: step.timeout } : {}),
      successCriteria: successCriteria(step.expect),
    }
    const outputs = {}
    for (const extract of step.extract ?? []) {
      const outputName = safeName(extract.name)
      outputs[outputName] = extract.query
        ? { context: '$response.body', selector: extract.query, type: 'jsonpath' }
        : extract.source === 'header'
          ? `$response.header.${extract.pointer}`
          : bodyExpression(extract.pointer)
      // Registered after the step's own translation: a step cannot reference its own output.
      expressions.set(extract.name, `$steps.${stepId}.outputs.${outputName}`)
    }
    if (Object.keys(outputs).length) out.outputs = outputs
    return out
  })

  const workflow = {
    workflowId: safeName(slugify(scenario?.name) || scenario?.id || 'workflow'),
    ...(scenario?.name ? { summary: scenario.name } : {}),
    ...(scenario?.description ? { description: scenario.description } : {}),
    ...(inputs.size
      ? {
          inputs: {
            type: 'object',
            properties: Object.fromEntries(
              [...inputs].map(([inputName, original]) => [
                inputName,
                {
                  type: 'string',
                  // The Arazzo import reads the original dotted name back from `description`.
                  ...(inputName === original ? {} : { description: original }),
                  ...(scenario?.inputs?.[original] === undefined
                    ? {}
                    : { default: scenario.inputs[original] }),
                },
              ]),
            ),
            required: [...inputs]
              .filter(([, original]) => scenario?.inputs?.[original] === undefined)
              .map(([inputName]) => inputName),
          },
        }
      : {}),
    steps,
  }

  return {
    arazzo: ARAZZO_VERSION,
    info: {
      title: scenario?.name || 'Scenario',
      version: '1.0.0',
      ...(scenario?.description ? { description: scenario.description } : {}),
    },
    sourceDescriptions: [{ name: source, url: sourceUrl, type: 'openapi' }],
    workflows: [workflow],
  }
}

export function publishedArazzo(entry, { ops = [], specUrl = '' } = {}) {
  if (entry?.arazzo) return entry.arazzo
  if (!specUrl) return null
  return toArazzo(entry?.scenario, { ops, sourceUrl: specUrl })
}

function operationRef(op, step, source) {
  if (op?.operationId) return { operationId: `$sourceDescriptions.${source}.${op.operationId}` }
  if (op) {
    return {
      operationPath: `{$sourceDescriptions.${source}.url}#${pointerFrom(['paths', op.path, op.method.toLowerCase()])}`,
    }
  }
  return { operationId: step.opId }
}

function queryStringParam(op, request, expressionFor) {
  const value = request.queryString
  if (!value) return []
  const declared = (op?.parameters ?? []).find((parameter) => parameter.in === 'querystring')
  return [param(declared?.name ?? 'querystring', 'querystring', value, expressionFor)]
}

function param(name, location, value, expressionFor) {
  return { name, in: location, value: paramExpression(value, expressionFor) }
}

function paramExpression(value, expressionFor) {
  if (Array.isArray(value)) return value.map((item) => toExpression(item, expressionFor))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toExpression(item, expressionFor)]),
    )
  }
  return toExpression(value, expressionFor)
}

function requestBody(op, request, expressionFor) {
  const content = op?.requestBody?.contents?.[request.mediaTypeIndex ?? 0] ?? null
  if (request.formFields?.length) {
    return {
      requestBody: {
        contentType: content?.mediaType ?? 'multipart/form-data',
        payload: Object.fromEntries(
          request.formFields.map((field) => [
            field.name,
            field.fileName !== undefined
              ? `@${field.fileName}`
              : toExpression(field.value, expressionFor),
          ]),
        ),
      },
    }
  }
  if (request.body == null || request.body === '') return {}
  return {
    requestBody: {
      contentType: content?.mediaType ?? 'application/json',
      payload: jsonPayload(request.body, expressionFor),
    },
  }
}

function jsonPayload(body, expressionFor) {
  try {
    return substituteDeep(JSON.parse(body), expressionFor)
  } catch {
    return toExpression(body, expressionFor)
  }
}

function substituteDeep(value, expressionFor) {
  if (typeof value === 'string') return toExpression(value, expressionFor)
  if (Array.isArray(value)) return value.map((item) => substituteDeep(item, expressionFor))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substituteDeep(item, expressionFor)]),
    )
  }
  return value
}

// A lone `{{var}}` becomes the bare expression, which keeps the value's type; the braced form
// always yields text.
function toExpression(template, expressionFor) {
  const value = String(template ?? '')
  const whole = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value)
  if (whole) return expressionFor(whole[1])
  return replaceVariables(value, (name) => `{${expressionFor(name)}}`)
}

function successCriteria(expect) {
  const criteria = [{ condition: statusCondition(expect?.status) }]
  for (const assertion of activeAssertions(expect)) {
    if (assertion.op === 'matches') {
      criteria.push({
        context: '$response.body',
        condition: assertion.query,
        type: 'jsonpath',
      })
      continue
    }
    if (assertion.op === 'regex') {
      criteria.push({
        context: bodyExpression(assertion.pointer),
        condition: assertion.value,
        type: 'regex',
      })
      continue
    }
    const target = bodyExpression(assertion.pointer)
    criteria.push({
      condition:
        assertion.op === 'equals'
          ? `${target} == ${literal(assertion.value)}`
          : `${target} != null`,
    })
  }
  return criteria
}

function bodyExpression(pointer) {
  return pointer ? `$response.body#${pointer}` : '$response.body'
}

function statusCondition(status) {
  const { min, max } = statusRange(status)
  if (min === max) return `$statusCode == ${min}`
  return `$statusCode >= ${min} && $statusCode <= ${max}`
}

function literal(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  const asText = String(value ?? '')
  // Numeric text stays unquoted: our runner treats "7" and 7 as equal.
  if (/^-?\d+(\.\d+)?$/.test(asText)) return asText
  return `'${asText.replace(/'/g, "\\'")}'`
}

function uniqueStepId(used, op, step, index) {
  const base = safeName(op ? op.operationId || slugify(op.id) : step.opId) || `step-${index + 1}`
  let candidate = base
  for (let i = 2; used.has(candidate); i += 1) candidate = `${base}-${i}`
  used.add(candidate)
  return candidate
}

// Arazzo allows a dot in names, but it is the separator in `$steps.x.outputs.y`.
function safeName(name) {
  return String(name ?? '').replace(/[^A-Za-z0-9_-]+/g, '_')
}
