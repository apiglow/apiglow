import { slugify } from '../openapi/model.js'

function i18nField(raw) {
  if (typeof raw === 'string') return raw.trim() ? raw : null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const map = {}
  for (const [lang, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim()) map[lang] = value
  }
  return Object.keys(map).length ? map : null
}

export function resolveI18n(value, lang = 'en') {
  if (typeof value === 'string') return value.trim() ? value : null
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return (
    [value[lang], value.en, ...Object.values(value)].find(
      (candidate) => typeof candidate === 'string' && candidate.trim(),
    ) ?? null
  )
}

function absolute(url, base) {
  try {
    return new URL(url, base).href
  } catch {
    return url
  }
}

function rebaseField(value, base) {
  if (typeof value === 'string') return absolute(value, base)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([lang, url]) => [
      lang,
      typeof url === 'string' ? absolute(url, base) : url,
    ]),
  )
}

export function rebaseDocsUrls(entries, base) {
  if (!Array.isArray(entries)) return []
  if (!base) return entries
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
    if (Array.isArray(entry.pages)) return { ...entry, pages: rebaseDocsUrls(entry.pages, base) }
    if (entry.url === undefined) return entry
    return { ...entry, url: rebaseField(entry.url, base) }
  })
}

export function manifestPages(data, base) {
  if (!Array.isArray(data?.pages)) throw new Error('manifest has no "pages" array')
  return rebaseDocsUrls(data.pages, base)
}

const ZONES = new Set(['top', 'bottom'])

function navZone(raw, warnings, path, topLevel) {
  if (raw.nav === undefined) return 'top'
  const value = typeof raw.nav === 'string' ? raw.nav.trim().toLowerCase() : ''
  if (!topLevel) {
    warnings.push(`${path}: "nav" is a top-level choice, ignored inside a group`)
    return 'top'
  }
  if (ZONES.has(value)) return value
  warnings.push(`${path}: unknown nav "${raw.nav}", ignored`)
  return 'top'
}

function normalizePageEntry(raw, warnings, path, topLevel) {
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : ''
  const content = i18nField(raw.content)
  const contentId = i18nField(raw.contentId)
  const url = i18nField(raw.url)
  if (!slug || !(content || contentId || url)) {
    warnings.push(
      `${path}: page dropped, "slug" and one of "content"/"contentId"/"url" are required`,
    )
    return null
  }
  const format = docsFormat(raw.format)
  if (raw.format !== undefined && !format) {
    warnings.push(`${path}: unknown format "${raw.format}", ignored`)
  }
  const changelog = raw.kind === 'changelog'
  if (raw.kind !== undefined && !changelog) {
    warnings.push(`${path}: unknown kind "${raw.kind}", ignored`)
  }
  return {
    kind: 'page',
    slug,
    title: i18nField(raw.title) ?? slug,
    content,
    contentId,
    url,
    format,
    changelog,
    home: raw.home === true,
    nav: navZone(raw, warnings, path, topLevel),
  }
}

function normalizeLinkEntry(raw, warnings, path, topLevel) {
  const href = typeof raw.href === 'string' ? raw.href.trim() : ''
  if (!href) {
    warnings.push(`${path}: external link dropped, "href" is required`)
    return null
  }
  return {
    kind: 'link',
    href,
    title: i18nField(raw.title) ?? href,
    nav: navZone(raw, warnings, path, topLevel),
  }
}

function normalizeGroupEntry(raw, warnings, path, topLevel) {
  const title = i18nField(raw.group)
  if (!title) {
    warnings.push(`${path}: group dropped, "group" must be a non-empty title`)
    return null
  }
  if (!Array.isArray(raw.pages)) {
    warnings.push(`${path}: group "${resolveI18n(title)}" dropped, "pages" is required`)
    return null
  }
  const entries = []
  raw.pages.forEach((child, index) => {
    const childPath = `${path}.pages[${index}]`
    if (child && typeof child === 'object' && child.group !== undefined) {
      warnings.push(`${childPath}: nested groups are not supported, dropped`)
      return
    }
    const entry = normalizeEntry(child, warnings, childPath)
    if (entry) entries.push(entry)
  })
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : slugify(resolveI18n(title)) || 'group'
  return {
    kind: 'group',
    id,
    title,
    collapsed: raw.collapsed === true,
    entries,
    nav: navZone(raw, warnings, path, topLevel),
  }
}

function normalizeEntry(raw, warnings, path, topLevel = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`${path}: not an object, dropped`)
    return null
  }
  if (raw.group !== undefined) return normalizeGroupEntry(raw, warnings, path, topLevel)
  if (raw.href !== undefined && raw.url === undefined) {
    return normalizeLinkEntry(raw, warnings, path, topLevel)
  }
  return normalizePageEntry(raw, warnings, path, topLevel)
}

export function normalizeDocsPages(raw, warnings = [], path = 'docsPages') {
  if (!Array.isArray(raw)) return []
  const entries = []
  raw.forEach((item, index) => {
    const entry = normalizeEntry(item, warnings, `${path}[${index}]`, true)
    if (entry) entries.push(entry)
  })
  return entries
}

function identity(entry) {
  if (entry.kind === 'page') return `page:${entry.slug}`
  if (entry.kind === 'group') return `group:${entry.id}`
  return `link:${entry.href}`
}

function mergeLevel(rootEntries, specEntries) {
  const overrides = new Map(specEntries.map((entry) => [identity(entry), entry]))
  const matched = new Set()
  const merged = rootEntries.map((entry) => {
    const key = identity(entry)
    const override = overrides.get(key)
    if (!override) return entry
    matched.add(key)
    if (entry.kind === 'group' && override.kind === 'group') {
      return { ...override, entries: mergeLevel(entry.entries, override.entries) }
    }
    return override
  })
  const appended = new Set()
  for (const entry of specEntries) {
    const key = identity(entry)
    if (matched.has(key) || appended.has(key)) continue
    appended.add(key)
    merged.push(entry)
  }
  return merged
}

function applyHomeUniqueness(entries, warnings) {
  let taken = null
  const visitPage = (page) => {
    if (!page.home) return page
    if (taken) {
      warnings.push(`docsPages: "home" is already set on "${taken}", ignored on "${page.slug}"`)
      return { ...page, home: false }
    }
    taken = page.slug
    return page
  }
  return entries.map((entry) => {
    if (entry.kind === 'page') return visitPage(entry)
    if (entry.kind !== 'group') return entry
    return {
      ...entry,
      entries: entry.entries.map((child) => (child.kind === 'page' ? visitPage(child) : child)),
    }
  })
}

export function mergeDocsPages(rootRaw, specRaw, warnings = []) {
  const root = normalizeDocsPages(rootRaw, warnings, 'docsPages')
  const spec = normalizeDocsPages(specRaw, warnings, 'openapi.specs[].docsPages')
  return applyHomeUniqueness(mergeLevel(root, spec), warnings)
}

const FORMATS = new Set(['markdown', 'html', 'text'])

export function docsFormat(raw) {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return FORMATS.has(value) ? value : null
}

export function docsPageFormat(page) {
  const declared = docsFormat(page?.format)
  if (declared) return declared
  const path = String(page?.url ?? '')
    .split(/[?#]/)[0]
    .toLowerCase()
  if (path.endsWith('.html')) return 'html'
  if (path.endsWith('.txt')) return 'text'
  return 'markdown'
}

export function dedentDocsContent(text) {
  const lines = String(text ?? '').split('\n')
  let indent = null
  for (const line of lines) {
    if (!line.trim()) continue
    const width = line.length - line.trimStart().length
    if (indent === null || width < indent) indent = width
  }
  if (!indent) return String(text ?? '')
  return lines.map((line) => (line.trim() ? line.slice(indent) : line.trimStart())).join('\n')
}

function resolveOutlineEntry(entry, lang) {
  if (entry.kind === 'link') {
    return { kind: 'link', href: entry.href, title: resolveI18n(entry.title, lang) ?? entry.href }
  }
  return {
    kind: 'page',
    slug: entry.slug,
    title: resolveI18n(entry.title, lang) ?? entry.slug,
    content: resolveI18n(entry.content, lang),
    contentId: resolveI18n(entry.contentId, lang),
    url: resolveI18n(entry.url, lang),
    format: entry.format ?? null,
    changelog: entry.changelog === true,
    home: entry.home === true,
  }
}

const routable = (entry) =>
  entry.kind === 'link' || Boolean(entry.content || entry.contentId || entry.url)

export function resolveDocsOutline(entries, lang = 'en') {
  const outline = []
  for (const entry of entries ?? []) {
    const nav = entry.nav === 'bottom' ? 'bottom' : 'top'
    if (entry.kind !== 'group') {
      const resolved = resolveOutlineEntry(entry, lang)
      if (routable(resolved)) outline.push({ ...resolved, nav })
      continue
    }
    const children = entry.entries.map((child) => resolveOutlineEntry(child, lang)).filter(routable)
    if (!children.length) continue
    outline.push({
      kind: 'group',
      id: entry.id,
      collapsed: entry.collapsed === true,
      title: resolveI18n(entry.title, lang) ?? entry.id,
      entries: children,
      nav,
    })
  }
  return [
    ...outline.filter((e) => e.nav !== 'bottom'),
    ...outline.filter((e) => e.nav === 'bottom'),
  ]
}

export function docsZoneEntries(outline, zone) {
  return (outline ?? []).filter((entry) => (entry.nav ?? 'top') === zone)
}

export function flattenDocsOutline(outline) {
  const pages = []
  for (const entry of outline ?? []) {
    if (entry.kind === 'page') pages.push(entry)
    else if (entry.kind === 'group') {
      for (const child of entry.entries) if (child.kind === 'page') pages.push(child)
    }
  }
  return pages
}

let activeSlugs = new Set()

export function setDocsPageIndex(pages) {
  activeSlugs = new Set((pages ?? []).map((page) => page.slug))
}

export function hasDocsPage(slug) {
  return activeSlugs.has(slug)
}
