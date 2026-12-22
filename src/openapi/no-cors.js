const SAFELISTED_NAMES = ['accept', 'accept-language', 'content-language', 'content-type']

const SAFE_CONTENT_TYPE_ESSENCES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
]

const LANGUAGE_VALUE = /^[0-9A-Za-z *,\-.;=]*$/

const UNSAFE_PUNCTUATION = '"():<>?@[\\]{}'

const NO_CORS_METHODS = ['GET', 'HEAD', 'POST']

export function isNoCorsMethod(method) {
  return NO_CORS_METHODS.includes(String(method).toUpperCase())
}

/** @returns {{ kept: Record<string,string>, dropped: string[] }} */
export function partitionNoCorsHeaders(headers) {
  const kept = {}
  const dropped = []
  for (const [name, value] of Object.entries(headers)) {
    if (isNoCorsSafelisted(name, value)) kept[name] = value
    else dropped.push(name)
  }
  return { kept, dropped }
}

export function isNoCorsSafelisted(name, value) {
  const lower = name.trim().toLowerCase()
  if (!SAFELISTED_NAMES.includes(lower)) return false
  // The Fetch standard caps the value at 128 bytes, not characters.
  if (new TextEncoder().encode(value).length > 128) return false
  if (lower === 'accept-language' || lower === 'content-language') return LANGUAGE_VALUE.test(value)
  if (hasCorsUnsafeByte(value)) return false
  if (lower !== 'content-type') return true
  return SAFE_CONTENT_TYPE_ESSENCES.includes(mimeEssence(value))
}

// The Fetch standard's "CORS-unsafe request-header byte": `/`, `;`, `=` and `,` are safe.
function hasCorsUnsafeByte(value) {
  for (const char of value) {
    const code = char.codePointAt(0)
    if (code < 0x20 && code !== 0x09) return true
    if (code === 0x7f) return true
    if (UNSAFE_PUNCTUATION.includes(char)) return true
  }
  return false
}

function mimeEssence(value) {
  const essence = value.split(';')[0].trim().toLowerCase()
  return /^[!#$%&'*+\-.^_`|~\w]+\/[!#$%&'*+\-.^_`|~\w]+$/.test(essence) ? essence : null
}
