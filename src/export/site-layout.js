// The hash added in `fileSlug` keeps two ids that sanitize alike from sharing a file.
const UNSAFE = /[^A-Za-z0-9._-]+/g

function hash32(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

export function fileSlug(id) {
  const raw = String(id ?? '')
  const safe = raw.replace(UNSAFE, '-').replace(/^[-.]+|[-.]+$/g, '')
  if (safe === raw) return raw
  return `${safe || 'x'}-${hash32(raw)}`
}

export function siteBase(siteUrl) {
  return String(siteUrl ?? '').split(/[#?]/)[0]
}

export function siteRoot(siteUrl) {
  const base = siteBase(siteUrl)
  return base.slice(0, base.lastIndexOf('/') + 1)
}

export function bakedPath(target, ext = 'html') {
  const { kind, id = '', specId = '' } = target ?? {}
  const dir = specId ? `s/${specId}/` : ''
  if (kind === 'overview') return `${dir}overview.${ext}`
  return `${dir}${kind}/${fileSlug(id)}.${ext}`
}

export const RECIPE_EXT = 'arazzo.json'

export function bakedUrl(siteUrl, target, ext = 'html') {
  return `${siteRoot(siteUrl)}${bakedPath(target, ext)}`
}

export function bakedUrls(siteUrl, { specId = '', ext = 'md' } = {}) {
  const at = (kind, id) => bakedUrl(siteUrl, { kind, id, specId }, ext)
  return {
    op: (id) => at('op', id),
    page: (slug) => at('page', slug),
    scenario: (id) => at('scenario', id),
  }
}
