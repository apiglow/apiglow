import { templatizeEntry } from '../export/redact.js'
import { templatizeState } from '../export/share.js'
import { extractPathValues, extractQueryValues } from '../openapi/request-builder.js'
import { normalizeRequest } from './model.js'

export function stepRequestFromState(state, sensitiveVariables = []) {
  return normalizeRequest(templatizeState(state, sensitiveVariables))
}

export function stepRequestFromEntry(entry, op) {
  const templated = templatizeEntry(entry)
  const url = templated.request?.url ?? ''
  const headers = templated.request?.headers ?? {}
  return normalizeRequest({
    path: extractPathValues(op.path, url),
    query: extractQueryValues(url, op) ?? {},
    headers: (Array.isArray(headers) ? headers : Object.entries(headers)).map(([name, value]) => ({
      name,
      value,
    })),
    body: templated.request?.body ?? null,
    mediaTypeIndex: 0,
  })
}
