export const TOKEN_PATTERN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+"
const TOKEN = new RegExp(`^${TOKEN_PATTERN}$`)

export function isToken(value) {
  return typeof value === 'string' && TOKEN.test(value)
}
