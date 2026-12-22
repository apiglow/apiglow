export function isCleartext(url) {
  if (typeof url !== 'string' || !/^http:/i.test(url.trim())) return false
  let host
  try {
    host = new URL(url.trim()).hostname
  } catch {
    return false
  }
  // The URL parser accepts an unresolved `{variable}` in a host.
  if (/[{}]/.test(host)) return false
  return !isLoopback(host)
}

export function isBlockedAsMixedContent(
  url,
  pageProtocol = globalThis.location?.protocol ?? '',
  base = globalThis.location?.href,
) {
  if (pageProtocol !== 'https:') return false
  let absolute
  try {
    absolute = new URL(url, base).href
  } catch {
    return false
  }
  return isCleartext(absolute)
}

// Secure Contexts §3.1 also trusts the spellings with a trailing dot.
function isLoopback(host) {
  const name = host.endsWith('.') ? host.slice(0, -1) : host
  return (
    name === 'localhost' ||
    name.endsWith('.localhost') ||
    /^127(\.\d{1,3}){3}$/.test(host) ||
    host === '[::1]'
  )
}
