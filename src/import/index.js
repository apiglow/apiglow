import { parseCurl } from './curl.js'
import { parseHar } from './har.js'
import { parsePostman } from './postman.js'

export function detectFormat(text) {
  const source = String(text ?? '').trim()
  if (!source) return null
  if (!source.startsWith('{')) return 'curl'
  let parsed
  try {
    parsed = JSON.parse(source)
  } catch {
    return null
  }
  if (parsed?.log?.entries) return 'har'
  if (Array.isArray(parsed?.item)) return 'postman'
  return null
}

export function parseImport(text) {
  const format = detectFormat(text)
  if (!format) {
    const empty = !String(text ?? '').trim()
    return {
      format: null,
      requests: [],
      warnings: [],
      errors: [{ code: empty ? 'import-empty' : 'import-format-unknown' }],
    }
  }
  const parse = { curl: parseCurl, postman: parsePostman, har: parseHar }[format]
  return { format, ...parse(text) }
}
