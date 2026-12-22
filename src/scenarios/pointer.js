const NOT_FOUND = { found: false, value: undefined }

// The replacement order is mandated by RFC 6901: `~` first when escaping, `~1` first when
// unescaping.
export function escapePointerToken(segment) {
  return String(segment).replaceAll('~', '~0').replaceAll('/', '~1')
}

export function unescapePointerToken(token) {
  return token.replaceAll('~1', '/').replaceAll('~0', '~')
}

export function resolvePointer(doc, pointer) {
  if (pointer === undefined || pointer === null || pointer === '')
    return { found: true, value: doc }
  const raw = String(pointer)
  if (!raw.startsWith('/')) return NOT_FOUND
  let current = doc
  for (const token of raw.slice(1).split('/')) {
    const key = unescapePointerToken(token)
    if (Array.isArray(current)) {
      if (!/^(0|[1-9][0-9]*)$/.test(key)) return NOT_FOUND
      const index = Number(key)
      if (index >= current.length) return NOT_FOUND
      current = current[index]
    } else if (current !== null && typeof current === 'object') {
      if (!Object.hasOwn(current, key)) return NOT_FOUND
      current = current[key]
    } else {
      return NOT_FOUND
    }
  }
  return { found: true, value: current }
}

export function pointerFrom(segments) {
  if (!segments?.length) return ''
  return segments.map((s) => `/${escapePointerToken(s)}`).join('')
}

export function pointerToPath(pointer) {
  if (pointer === undefined || pointer === null || pointer === '') return ''
  const raw = String(pointer)
  if (!raw.startsWith('/')) return raw
  const segments = raw
    .slice(1)
    .split('/')
    .map((token) => unescapePointerToken(token))
  if (segments.some((segment) => segment === '' || segment.includes('.'))) return raw
  return segments.join('.')
}

export function pathToPointer(path) {
  const raw = String(path ?? '').trim()
  if (raw === '') return ''
  if (raw.startsWith('/')) return raw
  return pointerFrom(raw.split('.'))
}
