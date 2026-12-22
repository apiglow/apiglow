const NEVER_IN_A_URI = /[\s<>"{}|\\^`\p{Cc}]/u

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

export function isUriReference(value) {
  if (!value.trim() || NEVER_IN_A_URI.test(value)) return false
  try {
    new URL(value, 'https://base.invalid/dir/')
    return true
  } catch {
    return false
  }
}

export function isAbsoluteUri(value) {
  return SCHEME.test(value) && isUriReference(value)
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+$/

export function isEmail(value) {
  return EMAIL.test(value)
}
