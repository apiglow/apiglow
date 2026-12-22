import { buildRequest } from '../openapi/request-builder.js'
import { applyExtracts, evaluateExpect, jsonBodyReader } from './evaluate.js'
import { needsInteractive } from './model.js'

const STEP_OK = 'ok'
const STEP_FAILED = 'failed'
const STEP_BLOCKED = 'blocked'
const STEP_SKIPPED = 'skipped'

export async function* runScenario(
  scenario,
  {
    ops = [],
    baseUrl = '',
    variables = {},
    runVariables = {},
    authInjectionFor = null,
    sender,
    interactive = false,
    fromIndex = 0,
  } = {},
) {
  const opsById = new Map((ops ?? []).map((op) => [op.id, op]))
  const runScope = { ...runVariables }
  const defaults = Object.fromEntries(
    Object.entries(scenario?.inputs ?? {}).map(([name, value]) => [
      name,
      { value, sensitive: false },
    ]),
  )
  const steps = scenario?.steps ?? []
  let stopped = false

  for (const [index, step] of steps.entries()) {
    if (index < fromIndex) continue
    const outcome = (fields) => stepOutcome(step, index, runScope, fields)
    const halt = () => {
      stopped = !step.continueOnFailure
    }

    if (stopped) {
      yield outcome({ status: STEP_SKIPPED, reason: 'not-reached' })
      continue
    }

    const op = opsById.get(step.opId)
    if (!op) {
      halt()
      yield outcome({ status: STEP_BLOCKED, reason: 'op-not-found' })
      continue
    }

    const warnings = Object.keys(runScope)
      .filter((name) => name in variables)
      .map((name) => ({ code: 'variable-shadowed', name }))
    const merged = { ...defaults, ...variables, ...runScope }

    if (!interactive && needsInteractive(step.request)) {
      halt()
      yield outcome({ status: STEP_BLOCKED, reason: 'needs-interactive', warnings })
      continue
    }

    const built = buildStepRequest(step, { op, baseUrl, variables: merged, authInjectionFor })
    if (built.missing.length || built.errors.length) {
      halt()
      yield outcome({
        status: STEP_BLOCKED,
        reason: built.missing.length ? 'missing-variables' : 'invalid-request',
        built,
        missing: built.missing,
        errors: built.errors,
        warnings,
      })
      continue
    }

    const result = await sender(built, { step, index, op })
    if (!result || result.error) {
      halt()
      yield outcome({
        status: STEP_FAILED,
        reason: result?.aborted ? 'timeout' : 'network',
        built,
        result: result ?? null,
        warnings,
      })
      continue
    }

    const judged = judgeStepResponse(step, result, runScope)
    if (judged.status !== STEP_OK) halt()
    yield outcome({ ...judged, built, result, warnings })
  }
}

export function stepOutcome(step, index, runScope, fields) {
  return {
    index,
    stepId: step.id,
    opId: step.opId,
    reason: null,
    built: null,
    result: null,
    checks: [],
    extracted: [],
    missing: [],
    errors: [],
    warnings: [],
    ...fields,
    variables: { ...runScope },
  }
}

export function judgeStepResponse(step, result, runScope) {
  if (!result || result.error) {
    return { status: STEP_FAILED, reason: 'network', checks: [], extracted: [] }
  }
  const readBody = jsonBodyReader(result.response)
  const extracted = applyExtracts(step.extract, result.response, readBody)
  Object.assign(runScope, extracted.values)
  const expect = evaluateExpect(step.expect, result.response, readBody)
  const ok = expect.ok && extracted.ok
  return {
    status: ok ? STEP_OK : STEP_FAILED,
    reason: ok ? null : expect.ok ? 'extract' : failureReason(expect.checks),
    checks: expect.checks,
    extracted: extracted.results,
  }
}

function buildStepRequest(step, { op, baseUrl = '', variables = {}, authInjectionFor = null }) {
  const request = step.request
  const content = op.requestBody?.contents?.[request.mediaTypeIndex] ?? null
  return buildRequest({
    op,
    baseUrl,
    pathValues: request.path,
    queryValues: request.query,
    cookieValues: request.cookie,
    queryString: request.queryString,
    headerRows: request.headers,
    body: request.body ?? '',
    formFields: request.formFields,
    mediaType: content?.mediaType ?? null,
    bodySchema: content?.schema ?? null,
    encodings: content?.encodings ?? null,
    authInjection: authInjectionFor?.(op, variables) ?? null,
    variables,
  })
}

export function summarize(results) {
  const counts = { ok: 0, failed: 0, blocked: 0, skipped: 0 }
  const persist = []
  let durationMs = 0
  for (const result of results ?? []) {
    counts[result.status] = (counts[result.status] ?? 0) + 1
    durationMs += result.result?.durationMs ?? 0
    for (const extract of result.extracted ?? []) {
      if (extract.ok && extract.persist) persist.push(extract)
    }
  }
  return {
    counts,
    total: (results ?? []).length,
    ok: counts.failed === 0 && counts.blocked === 0,
    durationMs,
    persist,
  }
}

function failureReason(checks) {
  return checks.find((c) => !c.ok)?.kind === 'status' ? 'status' : 'assertion'
}
