import { mergeDocsPages } from './docs/pages.js'

const ID_PATTERN = /^[a-z0-9-]+$/

const SPEC_KEYS = new Set([
  'id',
  'title',
  'url',
  'spec',
  'docsPages',
  'announcements',
  'environments',
  'scenarios',
  'hide',
  'overlays',
  'userOverlay',
  'tryIt',
  'branding',
  'features',
  'audit',
  'oauth',
  'theme',
  'language',
  'environmentsLocked',
])

const ROOT_ONLY_KEYS = {
  history: 'retention is a browser-wide storage cap, applied across all specs',
  openapi: 'declares the specs themselves',
  seo: 'indexability describes the served page, which all specs share',
}

const ROOT_ONLY_SUBKEYS = {
  theme: {
    custom: 'custom themes are injected once at boot, for the whole installation',
  },
}

export const MONO_SPEC_ID = 'default'

const REQUEST_CREDENTIALS_MODES = ['omit', 'same-origin', 'include']

export class SpecConfigError extends Error {}

function normalizeSpecTryIt(raw, id, warnings) {
  const tryIt = specBlock(raw, 'tryIt', id, warnings)
  if (
    'requestCredentials' in tryIt &&
    !REQUEST_CREDENTIALS_MODES.includes(tryIt.requestCredentials)
  ) {
    warnings.push(
      `openapi.specs ("${id}"): invalid tryIt.requestCredentials "${tryIt.requestCredentials}", falling back to the root value`,
    )
    delete tryIt.requestCredentials
  }
  return tryIt
}

function plainObject(raw) {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {}
}

function specBlock(raw, block, id, warnings) {
  const values = plainObject(raw)
  for (const [key, reason] of Object.entries(ROOT_ONLY_SUBKEYS[block] ?? {})) {
    if (!(key in values)) continue
    warnings.push(
      `openapi.specs ("${id}"): "${block}.${key}" cannot be overridden per spec (${reason}) — declare it at the root`,
    )
    delete values[key]
  }
  return values
}

function normalizeInlineSpec(raw) {
  if (typeof raw === 'string') return raw.trim() ? raw : null
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  return null
}

function emptySpec(id, { title = null, url = null, spec = null } = {}) {
  return {
    id,
    title,
    url,
    spec,
    docsPages: [],
    announcements: [],
    environments: [],
    scenarios: [],
    hide: [],
    overlays: [],
    userOverlay: undefined,
    tryIt: {},
    branding: {},
    features: {},
    oauth: {},
    theme: {},
    language: {},
    environmentsLocked: undefined,
  }
}

export function normalizeSpecsConfig(openapi = {}) {
  const warnings = []
  const rawSpecs = openapi.specs
  if (!Array.isArray(rawSpecs) || !rawSpecs.length) {
    const spec = normalizeInlineSpec(openapi.spec)
    if (spec && openapi.url) warnings.push('openapi.url is ignored when openapi.spec is provided')
    return {
      multi: false,
      specs: [emptySpec(MONO_SPEC_ID, { url: spec ? null : (openapi.url ?? null), spec })],
      defaultId: MONO_SPEC_ID,
      warnings,
    }
  }
  if (openapi.url || openapi.spec) {
    warnings.push('openapi.url/openapi.spec are ignored when openapi.specs is provided')
  }
  const specs = rawSpecs.map((raw, i) => {
    const id = String(raw?.id ?? '')
    if (!ID_PATTERN.test(id)) {
      throw new SpecConfigError(`openapi.specs[${i}]: invalid id "${id}" (expected [a-z0-9-]+)`)
    }
    const spec = normalizeInlineSpec(raw.spec)
    if (!raw.url && !spec)
      throw new SpecConfigError(`openapi.specs[${i}] ("${id}"): missing url or spec`)
    if (spec && raw.url)
      warnings.push(`openapi.specs ("${id}"): url is ignored when spec is provided`)
    for (const key of Object.keys(raw)) {
      if (SPEC_KEYS.has(key)) continue
      const reason = ROOT_ONLY_KEYS[key]
      warnings.push(
        reason
          ? `openapi.specs ("${id}"): "${key}" cannot be overridden per spec (${reason}) — declare it at the root`
          : `openapi.specs ("${id}"): unknown key "${key}", ignored`,
      )
    }
    return {
      ...emptySpec(id, {
        title: raw.title ? String(raw.title) : id,
        url: spec ? null : String(raw.url),
        spec,
      }),
      docsPages:
        Array.isArray(raw.docsPages) || typeof raw.docsPages === 'string' ? raw.docsPages : [],
      announcements:
        Array.isArray(raw.announcements) || typeof raw.announcements === 'string'
          ? raw.announcements
          : [],
      environments: Array.isArray(raw.environments) ? raw.environments : [],
      scenarios: Array.isArray(raw.scenarios) ? raw.scenarios : [],
      hide: Array.isArray(raw.hide) ? raw.hide : [],
      overlays: Array.isArray(raw.overlays) ? raw.overlays : [],
      userOverlay: raw.userOverlay,
      tryIt: normalizeSpecTryIt(raw.tryIt, id, warnings),
      branding: specBlock(raw.branding, 'branding', id, warnings),
      features: specBlock(raw.features, 'features', id, warnings),
      oauth: specBlock(raw.oauth, 'oauth', id, warnings),
      theme: specBlock(raw.theme, 'theme', id, warnings),
      language: specBlock(raw.language, 'language', id, warnings),
      environmentsLocked: raw.environmentsLocked ?? undefined,
    }
  })
  const ids = new Set()
  for (const spec of specs) {
    if (ids.has(spec.id)) throw new SpecConfigError(`openapi.specs: duplicate id "${spec.id}"`)
    ids.add(spec.id)
  }
  let defaultId = specs[0].id
  if (openapi.default != null) {
    if (!ids.has(openapi.default)) {
      throw new SpecConfigError(`openapi.default: unknown spec id "${openapi.default}"`)
    }
    defaultId = openapi.default
  }
  return { multi: true, specs, defaultId, warnings }
}

export function resolveActiveSpecId({ specs, defaultId }, candidates) {
  const known = new Set(specs.map((s) => s.id))
  for (const candidate of candidates) {
    if (candidate && known.has(candidate)) return candidate
  }
  return defaultId
}

function resolveScenarios(rootScenarios, spec, multi, warnings) {
  if (multi && (rootScenarios ?? []).length) {
    warnings.push(
      'scenarios: root declarations are ignored in multi-spec mode (declare them in openapi.specs[])',
    )
  }
  const raw = multi ? (spec.scenarios ?? []) : (rootScenarios ?? [])
  const entries = []
  const seen = new Set()
  raw.forEach((item, i) => {
    const id = String(item?.id ?? '')
    if (!ID_PATTERN.test(id)) {
      warnings.push(`scenarios[${i}]: invalid id "${id}" (expected [a-z0-9-]+)`)
      return
    }
    if (seen.has(id)) {
      warnings.push(`scenarios: duplicate id "${id}"`)
      return
    }
    const carried = item.document && typeof item.document === 'object' ? item.document : null
    if (!carried && !item.url) {
      warnings.push(`scenarios ("${id}"): missing url or document`)
      return
    }
    seen.add(id)
    // Leave `title` empty rather than falling back to the id: it would override the name the
    // loaded document carries.
    entries.push({
      id,
      title: item.title ? String(item.title) : '',
      url: item.url ? String(item.url) : '',
      document: carried,
      pinned: item.pinned === true,
    })
  })
  return entries
}

function mergeEnvironments(rootEnvs, spec) {
  const specNames = new Set((spec.environments ?? []).map((e) => String(e?.name ?? '')))
  return [
    ...(rootEnvs ?? []).filter((e) => !specNames.has(String(e?.name ?? ''))),
    ...(spec.environments ?? []),
  ]
}

export function resolveSpecConfig(config, spec, { multi = false } = {}) {
  const warnings = []
  const effective = {
    ...config,
    docsPages: mergeDocsPages(config.docsPages, spec.docsPages, warnings),
    announcements: [
      ...(Array.isArray(config.announcements) ? config.announcements : []),
      ...(Array.isArray(spec.announcements) ? spec.announcements : []),
    ],
    environments: mergeEnvironments(config.environments, spec),
    scenarios: resolveScenarios(config.scenarios, spec, multi, warnings),
    tryIt: { ...config.tryIt, ...spec.tryIt },
    branding: { ...config.branding, ...spec.branding },
    features: { ...config.features, ...spec.features },
    audit: {
      rules: { ...config.audit?.rules, ...spec.audit?.rules },
      overrides: [
        ...(Array.isArray(config.audit?.overrides) ? config.audit.overrides : []),
        ...(Array.isArray(spec.audit?.overrides) ? spec.audit.overrides : []),
      ],
    },
    oauth: { ...config.oauth, ...spec.oauth },
    theme: { ...config.theme, ...spec.theme },
    language: { ...config.language, ...spec.language },
    environmentsLocked: spec.environmentsLocked ?? config.environmentsLocked,
    openapi: {
      ...config.openapi,
      hide: [
        ...(Array.isArray(config.openapi?.hide) ? config.openapi.hide : []),
        ...(spec.hide ?? []),
      ],
      overlays: [
        ...(Array.isArray(config.openapi?.overlays) ? config.openapi.overlays : []),
        ...(spec.overlays ?? []),
      ],
      userOverlay:
        spec.userOverlay !== undefined ? spec.userOverlay : (config.openapi?.userOverlay ?? null),
    },
  }
  if (!REQUEST_CREDENTIALS_MODES.includes(effective.tryIt.requestCredentials)) {
    warnings.push(
      `tryIt.requestCredentials: invalid value "${effective.tryIt.requestCredentials}", falling back to "same-origin"`,
    )
    effective.tryIt = { ...effective.tryIt, requestCredentials: 'same-origin' }
  }
  return { config: effective, warnings }
}
