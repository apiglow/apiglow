const JSON_RE = /json/i

const TEXT_ESSENCES = new Set([
  'application/xml',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/csv',
  'application/graphql',
  'application/javascript',
  'application/ecmascript',
  'application/sql',
  'application/x-ndjson',
  'application/ndjson',
])
const TEXT_SUFFIX_RE = /\+(xml|yaml|json)$/i

export function bodyKind(content) {
  const media = mediaEssence(content?.mediaType)
  if (media === 'application/x-www-form-urlencoded') return 'urlencoded'
  if (media.startsWith('multipart/')) return 'multipart'
  if (isFileSchema(content?.schema)) return 'binary'
  if (!media) return 'text'
  if (JSON_RE.test(media)) return 'json'
  if (media.startsWith('text/') || TEXT_ESSENCES.has(media) || TEXT_SUFFIX_RE.test(media))
    return 'text'
  return 'binary'
}

// `format: byte` is left out: it is base64 text, not a file.
export function isFileSchema(schema) {
  return schema?.format === 'binary'
}

export function isFieldsKind(kind) {
  return kind === 'multipart' || kind === 'urlencoded'
}

export function fileBodyLabel(file) {
  if (!file?.name) return ''
  const details = [formatFileSize(file.size), file.type].filter(Boolean).join(', ')
  return details ? `@${file.name} (${details})` : `@${file.name}`
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function mediaEssence(mediaType) {
  return String(mediaType ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()
}
