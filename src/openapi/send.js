import { fileBodyLabel } from './body-kind.js'
import { diagnoseFailure, extractTransfer } from './insights.js'
import { canHaveBody, wireMethod } from './methods.js'
import { applyProxy } from './request-builder.js'

/**
 * @param {object} built - output of `buildRequest` (already validated: `missing` and
 *   `errors` empty — the caller blocks the send otherwise, rule 11).
 */
export async function send(
  built,
  {
    proxyUrl = null,
    proxyEnabled = false,
    credentials = 'same-origin',
    files = {},
    file = null,
    meter = null,
    signal = null,
    fetchImpl = null,
    diagnose = diagnoseFailure,
  } = {},
) {
  const doFetch = fetchImpl ?? globalThis.fetch
  const proxied = !!(proxyEnabled && proxyUrl)
  const url = proxied ? applyProxy(proxyUrl, built.url) : built.url
  const method = wireMethod(built.method)

  let fetchBody = canHaveBody(method) && built.body !== null ? built.body : undefined
  if (built.form && canHaveBody(method)) {
    const formData = new FormData()
    for (const field of built.form) {
      if (field.fileName !== undefined) {
        const file = files[field.name]
        if (file) formData.append(field.name, retyped(file, field.contentType))
      } else if (field.contentType) {
        formData.append(field.name, new Blob([field.value], { type: field.contentType }))
      } else {
        formData.append(field.name, field.value)
      }
    }
    fetchBody = formData
  }
  if (built.file && canHaveBody(method)) fetchBody = file ?? undefined

  const result = {
    url,
    proxied,
    requestBody: requestBodyFor(built),
    response: null,
    error: null,
    cause: null,
    durationMs: 0,
    headersMs: 0,
    sizeBytes: 0,
    transfer: null,
    diagnosis: null,
    aborted: false,
  }

  // Read before the meter starts: starting it forces a reflow.
  const startedAt = performance.now()
  meter?.start(startedAt)
  try {
    const response = await doFetch(url, {
      method,
      headers: built.headers,
      body: fetchBody,
      credentials,
      ...(signal ? { signal } : {}),
    })
    const headersAt = performance.now()
    result.headersMs = Math.round(headersAt - startedAt)
    meter?.headers({ atMs: headersAt, serverMs: serverTimingFromHeaders(response) })
    const { body, sizeBytes } = await readBodyWithProgress(response, (received, total) =>
      meter?.progress(received, total),
    )
    const endedAt = performance.now()
    result.durationMs = Math.round(endedAt - startedAt)
    result.sizeBytes = sizeBytes
    result.response = {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      body,
    }
    const timing = resourceEntry(response.url || url)
    result.transfer = extractTransfer(timing)
    meter?.done({ atMs: endedAt, sizeBytes, serverMs: serverTimingFromResourceEntry(timing) })
  } catch (err) {
    result.durationMs = Math.round(performance.now() - startedAt)
    meter?.fail()
    result.error = `${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`
    result.cause = err
    if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
      result.aborted = true
      return result
    }
    result.diagnosis = await diagnose({ url, proxied })
  }
  return result
}

export function historyEntry({ op, env = null, built, proxied = false }) {
  return {
    timestamp: Date.now(),
    envId: env?.id ?? null,
    envName: env?.name ?? null,
    opId: op.id,
    operationId: op.operationId ?? null,
    method: built.method,
    path: op.path,
    proxied,
    // The real target, never the proxied URL: replay and exports use it.
    request: {
      method: built.method,
      url: built.url,
      headers: built.headers,
      body: requestBodyFor(built),
      ...(built.form ? { form: built.form } : {}),
      ...(built.file ? { bodyFile: built.file } : {}),
    },
    sensitiveValues: built.used.filter((u) => u.sensitive).map((u) => u.value),
    usedVariables: built.used,
    response: null,
    error: null,
    durationMs: 0,
    headersMs: 0,
    diagnosis: null,
    transfer: null,
  }
}

export function applyResult(entry, result) {
  entry.proxied = result.proxied
  entry.request.body = result.requestBody
  entry.response = result.response
  entry.error = result.error
  entry.durationMs = result.durationMs
  entry.headersMs = result.headersMs
  entry.diagnosis = result.diagnosis
  entry.transfer = result.transfer
  return entry
}

function retyped(file, contentType) {
  if (!contentType || file.type === contentType) return file
  return new File([file], file.name, { type: contentType, lastModified: file.lastModified })
}

function requestBodyFor(built) {
  if (!canHaveBody(built.method)) return null
  if (built.form) return built.form.map(formEntryLine).join('\n')
  if (built.file) return fileBodyLabel(built.file)
  return built.body
}

function formEntryLine(field) {
  return field.fileName !== undefined
    ? `${field.name}=@${field.fileName}`
    : `${field.name}=${field.value}`
}

export async function readBodyWithProgress(response, onProgress) {
  if (!response.body?.getReader) {
    const body = await response.text()
    return { body, sizeBytes: new Blob([body]).size }
  }
  const contentLength = Number(response.headers.get('content-length')) || 0
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let body = ''
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    body += decoder.decode(value, { stream: true })
    onProgress?.(received, contentLength)
  }
  body += decoder.decode()
  return { body, sizeBytes: received }
}

export function serverTimingFromHeaders(response) {
  const header = response.headers.get('server-timing')
  if (!header) return null
  const metrics = new Map()
  for (const item of header.split(',')) {
    const [name, ...params] = item.split(';')
    const dur = params.map((p) => /^\s*dur\s*=\s*([\d.]+)/.exec(p)).find(Boolean)
    if (dur) metrics.set(name.trim().toLowerCase(), Number(dur[1]))
  }
  if (!metrics.size) return null
  for (const key of ['total', 'app', 'server', 'backend']) {
    if (metrics.has(key)) return metrics.get(key)
  }
  return Math.max(...metrics.values())
}

// The browser publishes this entry only once the response is complete.
function resourceEntry(url) {
  try {
    const entries = performance.getEntriesByName(url, 'resource')
    return entries[entries.length - 1] ?? null
  } catch {
    return null
  }
}

function serverTimingFromResourceEntry(entry) {
  // Both read 0 cross-origin without `Timing-Allow-Origin`.
  if (!entry?.requestStart || !entry?.responseStart) return null
  return entry.responseStart - entry.requestStart
}
