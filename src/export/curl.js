import { wireMethod } from '../openapi/methods.js'
import { redactEntry, templatizeEntry } from './redact.js'

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

export function toCurl({ method, url, headers = {}, body = null, form = null, file = null }) {
  const lines = [`curl -X ${wireMethod(method)} ${shellQuote(url)}`]
  for (const [name, value] of Object.entries(headers)) {
    lines.push(`-H ${shellQuote(`${name}: ${value}`)}`)
  }
  if (form?.length) {
    for (const f of form) {
      const value = f.fileName !== undefined ? `${f.name}=@${f.fileName}` : `${f.name}=${f.value}`
      const suffix = [
        f.contentType ? `;type=${f.contentType}` : '',
        ...(f.headers ?? []).map((h) => `;headers="${h.name}: ${h.value}"`),
      ].join('')
      lines.push(`--form ${shellQuote(value + suffix)}`)
    }
  } else if (file?.name) {
    // `--data` would strip the newlines of the file.
    lines.push(`--data-binary ${shellQuote(`@${file.name}`)}`)
  } else if (body !== null && body !== undefined && body !== '') {
    lines.push(`--data ${shellQuote(body)}`)
  }
  return lines.join(' \\\n  ')
}

export function curlFromEntry(entry, { redact = true, substitute = true } = {}) {
  let source = entry
  if (!substitute) source = templatizeEntry(entry)
  if (redact) source = redactEntry(source)
  const headers = Array.isArray(source.request.headers)
    ? Object.fromEntries(source.request.headers)
    : (source.request.headers ?? {})
  return toCurl({
    method: entry.method,
    url: source.request.url,
    headers,
    body: source.request.body,
    form: source.request.form,
    file: source.request.bodyFile,
  })
}
