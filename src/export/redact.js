export const MASK = '••••'

export function redactText(value, sensitiveValues, mask = MASK) {
  let out = String(value ?? '')
  for (const secret of sensitiveValues ?? []) {
    if (!secret) continue
    for (const spelling of spellings(secret)) out = out.split(spelling).join(mask)
  }
  return out
}

// A secret in the URL is percent-encoded in a path, form-encoded in a query. Longest first: a
// shorter spelling must not cut a longer one.
function spellings(value) {
  const text = String(value)
  const forms = new Set([
    text,
    encodeURIComponent(text),
    new URLSearchParams([['', text]]).toString().slice(1),
  ])
  return [...forms].sort((a, b) => b.length - a.length)
}

function transformEntry(entry, fn) {
  const mapHeaders = (headers) => {
    if (!headers) return headers
    if (Array.isArray(headers)) return headers.map(([k, v]) => [k, fn(v)])
    return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, fn(v)]))
  }
  const mapBody = (body) => (body === null || body === undefined ? body : fn(body))
  const mapForm = (form) =>
    form?.map((field) =>
      field.fileName !== undefined ? field : { ...field, value: fn(field.value) },
    )
  return {
    ...entry,
    request: entry.request
      ? {
          ...entry.request,
          url: fn(entry.request.url),
          headers: mapHeaders(entry.request.headers),
          body: mapBody(entry.request.body),
          ...(entry.request.form ? { form: mapForm(entry.request.form) } : {}),
        }
      : entry.request,
    response: entry.response
      ? {
          ...entry.response,
          headers: mapHeaders(entry.response.headers),
          body: mapBody(entry.response.body),
        }
      : entry.response,
  }
}

export function redactEntry(entry, mask = MASK) {
  const secrets = entry.sensitiveValues ?? []
  return transformEntry(entry, (value) => redactText(value, secrets, mask))
}

export function templatizeEntry(entry) {
  const variables = (entry.usedVariables ?? []).filter((v) => v.value)
  const apply = (value) =>
    variables.reduce(
      (acc, v) =>
        spellings(v.value).reduce(
          (text, spelling) => text.split(spelling).join(`{{${v.name}}}`),
          acc,
        ),
      String(value ?? ''),
    )
  return transformEntry(entry, apply)
}
