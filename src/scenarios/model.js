import { referencedVariables } from '../env/interpolate.js'
import { normalizeParamValue, paramValueTemplates } from '../openapi/params.js'
import { STATUS_CLASS_RE } from './evaluate.js'

const SCENARIO_FORMAT = 'apiglow-scenario'
const SCENARIO_VERSION = 1

const CONFIG_ID_RE = /^[A-Za-z0-9._-]+$/

export function isConfigScenarioId(id) {
  return typeof id === 'string' && CONFIG_ID_RE.test(id)
}
const VAR_NAME_RE = /^[\w.-]+$/
const SOURCES = ['body', 'header']
const ASSERT_OPS = ['exists', 'equals', 'regex', 'matches']

export function createScenario({ name = '', description = '' } = {}) {
  return {
    id: crypto.randomUUID(),
    name: String(name),
    description: String(description),
    source: 'local',
    inputs: {},
    steps: [],
  }
}

export function createStep({ opId, request = null, note = '' } = {}) {
  return {
    id: crypto.randomUUID(),
    opId: String(opId ?? ''),
    note: String(note ?? ''),
    request: normalizeRequest(request),
    expect: null,
    extract: [],
    continueOnFailure: false,
    timeout: undefined,
  }
}

export function normalizeScenario(raw, { source = 'local', id = null } = {}) {
  const errors = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { scenario: null, errors: [{ code: 'scenario-invalid' }] }
  }
  const wantedId = id ?? raw.id
  let scenarioId = typeof wantedId === 'string' ? wantedId.trim() : ''
  if (source === 'config') {
    if (!CONFIG_ID_RE.test(scenarioId)) {
      errors.push({ code: 'scenario-id-invalid', id: scenarioId })
      return { scenario: null, errors }
    }
  } else if (!scenarioId) {
    scenarioId = crypto.randomUUID()
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) errors.push({ code: 'scenario-name-missing' })

  const steps = []
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : []
  if (!Array.isArray(raw.steps) && raw.steps !== undefined)
    errors.push({ code: 'scenario-steps-invalid' })
  rawSteps.forEach((rawStep, index) => {
    const { step, errors: stepErrors } = normalizeStep(rawStep)
    for (const error of stepErrors) errors.push({ ...error, index })
    if (step) steps.push(step)
  })

  return {
    scenario: {
      id: scenarioId,
      name,
      description: typeof raw.description === 'string' ? raw.description : '',
      source: source === 'config' ? 'config' : 'local',
      inputs: normalizeInputs(raw.inputs),
      steps,
    },
    errors,
  }
}

function normalizeInputs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const inputs = {}
  for (const [name, value] of Object.entries(raw)) {
    if (!VAR_NAME_RE.test(name)) continue
    if (value === null || value === undefined || typeof value === 'object') continue
    inputs[name] = String(value)
  }
  return inputs
}

function normalizeStep(raw) {
  const errors = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { step: null, errors: [{ code: 'step-invalid' }] }
  const opId = typeof raw.opId === 'string' ? raw.opId.trim() : ''
  if (!opId) return { step: null, errors: [{ code: 'step-op-missing' }] }

  const extract = []
  for (const rawExtract of Array.isArray(raw.extract) ? raw.extract : []) {
    const { value, error } = normalizeExtract(rawExtract)
    if (error) errors.push(error)
    if (value) extract.push(value)
  }

  return {
    step: {
      id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
      opId,
      note: typeof raw.note === 'string' ? raw.note : '',
      request: normalizeRequest(raw.request),
      expect: normalizeExpect(raw.expect, errors),
      extract,
      continueOnFailure: raw.continueOnFailure === true,
      timeout: normalizeTimeout(raw.timeout, errors),
    },
    errors,
  }
}

function normalizeTimeout(raw, errors) {
  if (raw === undefined || raw === null || raw === '') return undefined
  const value = Number(raw)
  if (Number.isInteger(value) && value > 0) return value
  errors.push({ code: 'step-timeout-invalid', timeout: raw })
  return undefined
}

export function normalizeRequest(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const stringMap = (obj) =>
    Object.fromEntries(
      Object.entries(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {})
        .map(([name, value]) => [name, normalizeParamValue(value)])
        .filter(([, value]) => value !== undefined),
    )
  const formFields = Array.isArray(source.formFields)
    ? source.formFields
        .filter((f) => f && typeof f === 'object' && typeof f.name === 'string' && f.name)
        .map((f) => ({
          name: f.name,
          value: typeof f.value === 'string' || typeof f.value === 'number' ? String(f.value) : '',
          fileName: typeof f.fileName === 'string' && f.fileName ? f.fileName : undefined,
        }))
    : null
  return {
    path: stringMap(source.path),
    query: stringMap(source.query),
    cookie: stringMap(source.cookie),
    queryString: typeof source.queryString === 'string' ? source.queryString : '',
    headers: (Array.isArray(source.headers) ? source.headers : [])
      .filter((row) => row && typeof row === 'object' && typeof row.name === 'string' && row.name)
      .map((row) => ({ name: row.name, value: typeof row.value === 'string' ? row.value : '' })),
    body: typeof source.body === 'string' ? source.body : null,
    mediaTypeIndex:
      Number.isInteger(source.mediaTypeIndex) && source.mediaTypeIndex >= 0
        ? source.mediaTypeIndex
        : 0,
    formFields: formFields?.length ? formFields : null,
    bodyFileName:
      typeof source.bodyFileName === 'string' && source.bodyFileName
        ? source.bodyFileName
        : undefined,
  }
}

export function needsInteractive(request) {
  return !!request?.bodyFileName || (request?.formFields ?? []).some((f) => f.fileName)
}

export function normalizeExpect(raw, errors = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const assertions = []
  for (const rawAssertion of Array.isArray(raw.assertions) ? raw.assertions : []) {
    if (!rawAssertion || typeof rawAssertion !== 'object') {
      errors.push({ code: 'assertion-invalid' })
      continue
    }
    const op = ASSERT_OPS.includes(rawAssertion.op) ? rawAssertion.op : 'exists'
    if (op === 'matches') {
      assertions.push({
        op,
        query: typeof rawAssertion.query === 'string' ? rawAssertion.query : '',
      })
      continue
    }
    assertions.push({
      pointer: typeof rawAssertion.pointer === 'string' ? rawAssertion.pointer : '',
      op,
      value: op === 'exists' ? undefined : (rawAssertion.value ?? ''),
    })
  }
  const status = normalizeStatus(raw.status)
  if (raw.status !== undefined && status === null)
    errors.push({ code: 'expect-status-invalid', status: raw.status })
  if (status === null && !assertions.length) return null
  return { status: status ?? undefined, assertions }
}

function normalizeStatus(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 100 && raw <= 599) return raw
  const asText = String(raw)
  if (STATUS_CLASS_RE.test(asText)) return asText.toLowerCase()
  if (/^[1-5][0-9]{2}$/.test(asText)) return Number(asText)
  return null
}

function normalizeExtract(raw) {
  if (!raw || typeof raw !== 'object') return { value: null, error: { code: 'extract-invalid' } }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!VAR_NAME_RE.test(name)) return { value: null, error: { code: 'extract-name-invalid', name } }
  const persist = raw.persist === true
  // An empty query is still a query: a row being filled in must keep its mode across a reload.
  if (typeof raw.query === 'string') {
    return {
      value: {
        name,
        source: 'body',
        query: raw.query,
        persist,
        sensitive: raw.sensitive === true || (persist && name.startsWith('auth.')),
      },
      error: null,
    }
  }
  return {
    value: {
      name,
      source: SOURCES.includes(raw.source) ? raw.source : 'body',
      pointer: typeof raw.pointer === 'string' ? raw.pointer : '',
      persist,
      sensitive: raw.sensitive === true || (persist && name.startsWith('auth.')),
    },
    error: null,
  }
}

export function duplicateScenario(scenario, { name } = {}) {
  return {
    ...scenario,
    id: crypto.randomUUID(),
    name: name ?? scenario.name,
    source: 'local',
    steps: (scenario.steps ?? []).map((step) => ({ ...step, id: crypto.randomUUID() })),
  }
}

export function scenarioVariables(scenario) {
  const required = new Set()
  const produced = new Set(Object.keys(scenario?.inputs ?? {}))
  for (const step of scenario?.steps ?? []) {
    for (const name of stepReferences(step)) {
      if (!produced.has(name)) required.add(name)
    }
    for (const extract of step.extract ?? []) produced.add(extract.name)
  }
  return { required: [...required], produced: [...produced] }
}

export function stepReferences(step) {
  const request = step?.request ?? {}
  const templates = [
    ...paramValueTemplates(request.path),
    ...paramValueTemplates(request.query),
    ...paramValueTemplates(request.cookie),
    request.queryString,
    ...(request.headers ?? []).flatMap((h) => [h.name, h.value]),
    request.body,
    ...(request.formFields ?? []).map((f) => f.value),
  ]
  const names = new Set()
  for (const template of templates) {
    for (const name of referencedVariables(template)) names.add(name)
  }
  return names
}

export function encodeScenarioFile(scenario) {
  // `id` is left out: importing the file twice would overwrite the first copy.
  const { id, source, ...rest } = scenario ?? {}
  return { format: SCENARIO_FORMAT, v: SCENARIO_VERSION, scenario: rest }
}

export function decodeScenarioFile(raw, options = {}) {
  let payload = raw
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw)
    } catch {
      return { scenario: null, errors: [{ code: 'file-invalid-json' }] }
    }
  }
  if (!payload || typeof payload !== 'object')
    return { scenario: null, errors: [{ code: 'file-invalid' }] }
  if (payload.format !== SCENARIO_FORMAT)
    return { scenario: null, errors: [{ code: 'file-format-unknown' }] }
  if (payload.v !== SCENARIO_VERSION)
    return { scenario: null, errors: [{ code: 'file-version-unknown', v: payload.v }] }
  return normalizeScenario(payload.scenario, options)
}
