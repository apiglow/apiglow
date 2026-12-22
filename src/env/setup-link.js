import { fromBase64Url, toBase64Url } from '../export/share.js'
import { normalizeEnvColor } from './colors.js'

const SETUP_LINK_VERSION = 1

export const SETUP_CAPS = {
  payloadBytes: 8 * 1024,
  variables: 50,
  headers: 20,
  nameChars: 200,
  valueChars: 4 * 1024,
  urlWarnChars: 2000,
}

export function defaultSetupSelection(env) {
  return {
    baseUrl: true,
    color: true,
    variables: Object.fromEntries(
      (env?.variables ?? []).filter((v) => v?.name).map((v) => [v.name, v.sensitive !== true]),
    ),
    headers: Object.fromEntries(
      (env?.defaultHeaders ?? []).filter((h) => h?.name).map((h) => [h.name, true]),
    ),
  }
}

export function setupSharesSecret(env, selection) {
  return (env?.variables ?? []).some(
    (v) => v?.name && v.sensitive === true && v.value && selection?.variables?.[v.name] === true,
  )
}

export function setupFormPayload(form) {
  const named = (rows) =>
    (rows ?? [])
      .map((row) => ({ ...row, name: String(row?.name ?? '').trim() }))
      .filter((row) => row.name)
  const variables = named(form?.variables)
  const headers = named(form?.headers)
  return {
    env: {
      name: String(form?.name ?? '').trim(),
      baseUrl: String(form?.baseUrl ?? '').trim(),
      color: form?.color ?? null,
      variables: variables.map(({ name, value, sensitive }) => ({
        name,
        value: String(value ?? ''),
        sensitive: sensitive === true,
      })),
      defaultHeaders: headers.map(({ name, value }) => ({ name, value: String(value ?? '') })),
    },
    selection: {
      baseUrl: true,
      color: true,
      variables: Object.fromEntries(variables.map((row) => [row.name, row.carry === true])),
      headers: Object.fromEntries(headers.map((row) => [row.name, true])),
    },
  }
}

const ISSUE_MAX = {
  variables: SETUP_CAPS.variables,
  headers: SETUP_CAPS.headers,
  nameChars: SETUP_CAPS.nameChars,
  valueChars: SETUP_CAPS.valueChars,
}

export function setupFormIssues(env) {
  const issues = []
  const code = (name) => issues.push({ code: name, max: ISSUE_MAX[name] })
  if (!env.name) issues.push({ code: 'name' })
  if (env.variables.length > SETUP_CAPS.variables) code('variables')
  if (env.defaultHeaders.length > SETUP_CAPS.headers) code('headers')
  const overName = (row) => row.name.length > SETUP_CAPS.nameChars
  if (
    env.name.length > SETUP_CAPS.nameChars ||
    env.variables.some(overName) ||
    env.defaultHeaders.some(overName)
  )
    code('nameChars')
  const overValue = (row) => row.value.length > SETUP_CAPS.valueChars
  if (
    env.baseUrl.length > SETUP_CAPS.valueChars ||
    env.variables.some(overValue) ||
    env.defaultHeaders.some(overValue)
  )
    code('valueChars')
  for (const name of [...duplicateNames(env.variables), ...duplicateNames(env.defaultHeaders)])
    issues.push({ code: 'duplicate', name })
  return issues
}

function duplicateNames(rows) {
  const seen = new Set()
  const twice = new Set()
  for (const { name } of rows) {
    if (seen.has(name)) twice.add(name)
    seen.add(name)
  }
  return [...twice]
}

export function encodeSetupLink(env, selection = defaultSetupSelection(env), { specId } = {}) {
  const link = { name: String(env?.name ?? '') }
  if (selection?.baseUrl === true && env?.baseUrl) link.baseUrl = String(env.baseUrl)
  if (selection?.color === true && normalizeEnvColor(env?.color)) link.color = env.color
  const vars = (env?.variables ?? [])
    .filter((v) => v?.name)
    .map((v) => {
      const value = selection?.variables?.[v.name] === true ? String(v.value ?? '') : ''
      return v.sensitive === true ? [v.name, value, true] : [v.name, value]
    })
  const headers = (env?.defaultHeaders ?? [])
    .filter((h) => h?.name && selection?.headers?.[h.name] === true)
    .map((h) => [h.name, String(h.value ?? '')])
  if (vars.length) link.vars = vars
  if (headers.length) link.headers = headers
  const payload = { v: SETUP_LINK_VERSION }
  if (specId) payload.spec = String(specId)
  payload.env = link
  return toBase64Url(JSON.stringify(payload))
}

function reject(bound) {
  console.error(`[api-doc] setup link rejected: ${bound}`)
  return null
}

const isName = (v) => typeof v === 'string' && v.length > 0 && v.length <= SETUP_CAPS.nameChars
const isValue = (v) => typeof v === 'string' && v.length <= SETUP_CAPS.valueChars

function decodeRows(rows, max) {
  if (rows === undefined) return []
  if (!Array.isArray(rows) || rows.length > max) return null
  const out = []
  const seen = new Set()
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2 || row.length > 3) return null
    const [name, value, sensitive] = row
    if (!isName(name) || !isValue(value)) return null
    if (sensitive !== undefined && typeof sensitive !== 'boolean') return null
    if (seen.has(name)) return null
    seen.add(name)
    out.push({ name, value, sensitive: sensitive === true })
  }
  return out
}

export function decodeSetupLink(encoded) {
  const raw = String(encoded ?? '')
  // Checked before decoding: base64 expands by 4/3, so no payload within the cap reaches twice
  // its size.
  if (raw.length > SETUP_CAPS.payloadBytes * 2) return reject('payloadBytes')
  let json
  try {
    json = fromBase64Url(raw)
  } catch {
    return null
  }
  if (new TextEncoder().encode(json).length > SETUP_CAPS.payloadBytes) return reject('payloadBytes')
  let payload
  try {
    payload = JSON.parse(json)
  } catch {
    return null
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  if (payload.v !== SETUP_LINK_VERSION) return null
  if (payload.spec !== undefined && !isName(payload.spec)) return null
  const link = payload.env
  if (!link || typeof link !== 'object' || Array.isArray(link)) return null
  if (!isName(link.name)) return reject('nameChars')
  if (link.baseUrl !== undefined && !isValue(link.baseUrl)) return reject('valueChars')
  const variables = decodeRows(link.vars, SETUP_CAPS.variables)
  if (!variables) return reject('variables')
  const defaultHeaders = decodeRows(link.headers, SETUP_CAPS.headers)
  if (!defaultHeaders) return reject('headers')
  return {
    v: SETUP_LINK_VERSION,
    spec: payload.spec ?? null,
    env: {
      name: link.name,
      baseUrl: link.baseUrl ?? '',
      color: normalizeEnvColor(link.color),
      variables,
      defaultHeaders: defaultHeaders.map(({ name, value }) => ({ name, value })),
    },
  }
}

function planRow(link, local) {
  if (!local) return { action: 'add', value: link.value }
  if (link.value && link.value !== local.value) return { action: 'set', value: link.value }
  return { action: 'keep', value: local.value }
}

export function planSetup(payload, { env = null } = {}) {
  const link = payload?.env
  if (!link) return null
  const localVars = new Map((env?.variables ?? []).filter((v) => v?.name).map((v) => [v.name, v]))
  const localHeaders = new Map(
    (env?.defaultHeaders ?? []).filter((h) => h?.name).map((h) => [h.name, h]),
  )
  return {
    mode: env ? 'update' : 'create',
    name: link.name,
    baseUrl:
      link.baseUrl && link.baseUrl !== (env?.baseUrl ?? '')
        ? { from: env?.baseUrl ?? '', to: link.baseUrl }
        : null,
    color:
      link.color && link.color !== (env?.color ?? null)
        ? { from: env?.color ?? null, to: link.color }
        : null,
    variables: (link.variables ?? []).map((v) => {
      const local = localVars.get(v.name)
      return {
        name: v.name,
        ...planRow(v, local),
        // The local flag counts too: a value set over a variable already marked sensitive must
        // stay masked in the preview.
        sensitive: v.sensitive === true || local?.sensitive === true,
      }
    }),
    headers: (link.defaultHeaders ?? []).map((h) => ({
      name: h.name,
      ...planRow(h, localHeaders.get(h.name)),
    })),
  }
}

export function applySetupPlan(plan, { envStore, env: match = null }) {
  const env = match ?? envStore.create({ name: plan.name })
  const patch = {}
  if (plan.baseUrl) patch.baseUrl = plan.baseUrl.to
  if (plan.color) patch.color = plan.color.to
  const changedHeaders = plan.headers.filter((row) => row.action !== 'keep')
  if (changedHeaders.length) {
    // Rows are copied, not just the array: the loop writes into them, and `env` belongs to the
    // store.
    const headers = env.defaultHeaders.map((h) => ({ ...h }))
    for (const row of changedHeaders) {
      const existing = headers.find((h) => h.name === row.name)
      if (existing) existing.value = row.value
      else headers.push({ name: row.name, value: row.value })
    }
    patch.defaultHeaders = headers
  }
  if (Object.keys(patch).length) envStore.update(env.id, patch)
  for (const row of plan.variables) {
    if (row.action === 'keep') continue
    envStore.setVariable(env.id, row.name, row.value, { sensitive: row.sensitive })
  }
  envStore.select(env.id)
  return env
}
