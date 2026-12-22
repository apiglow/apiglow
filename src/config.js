const CONFIG_DEFAULTS = {
  openapi: { url: null, hide: [], overlays: [], userOverlay: null },
  theme: { default: 'system', available: ['apiglow', 'apiglow-dark'], custom: [] },
  language: { default: 'browser', available: ['en', 'fr'] },
  environments: [],
  environmentsLocked: false,
  docsPages: [],
  announcements: [],
  feedback: { url: null },
  scenarios: [],
  features: { scenarios: true, audit: true, onboarding: false, ci: true },
  audit: { rules: {}, overrides: [] },
  branding: { productName: 'API Docs', logoUrl: null },
  tryIt: { proxyUrl: null, requestCredentials: 'same-origin' },
  oauth: {},
  history: { maxEntries: 500, maxAgeDays: 30 },
  seo: { index: true },
}

function mergeConfig(defaults, overrides) {
  const out = { ...defaults }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    const base = defaults[key]
    const bothPlainObjects =
      base &&
      typeof base === 'object' &&
      !Array.isArray(base) &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    out[key] = bothPlainObjects ? mergeConfig(base, value) : value
  }
  return out
}

export function hostConfig(raw) {
  return mergeConfig(CONFIG_DEFAULTS, raw)
}
