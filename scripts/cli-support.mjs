import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { t } from '../src/i18n/index.js'
import { loadApiModel, loadInlineApiModel, SchemaLoadError } from '../src/openapi/loader.js'
import { resolveSpecConfig } from '../src/specs.js'

export class CliError extends Error {}

export const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i

export function refUrl(ref, base) {
  const value = String(ref ?? '')
  if (HAS_SCHEME.test(value)) return new URL(value)
  return new URL(base.protocol === 'file:' ? value.replace(/^\/+/, '') : value, base)
}

export async function readText(url) {
  if (url.protocol === 'file:') return readFile(fileURLToPath(url), 'utf8')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url.href}`)
  return response.text()
}

// `../i18n/` from `scripts/` in the repo, `./i18n/` from the published `dist/cli.js`.
const CATALOG_BASES = ['../i18n/', './i18n/']

export async function catalog(language) {
  if (!language || language === 'en') return null
  let last
  for (const base of CATALOG_BASES) {
    const url = new URL(`${base}${language}.json`, import.meta.url)
    try {
      return JSON.parse(await readFile(fileURLToPath(url), 'utf8'))
    } catch (err) {
      last = err
    }
  }
  throw new CliError(`unknown --language "${language}" (${last.message})`)
}

export async function loadSpecModel(config, spec, { multi, base, warnings, anyContent = false }) {
  const resolved = resolveSpecConfig(config, spec, { multi })
  for (const warning of resolved.warnings) warnings.push(warning)
  const effective = resolved.config
  const options = {
    hide: effective.openapi.hide,
    // Made absolute here: ref-parser would resolve a relative overlay against the working
    // directory, not the config.
    overlays: effective.openapi.overlays.map((entry) =>
      typeof entry === 'string' ? refUrl(entry, base).href : entry,
    ),
    // Not an omission: `openapi.userOverlay` seeds one browser, and a command reads the
    // documentation as published.
    userOverlay: null,
    anyVersion: anyContent,
  }
  if (!spec.url && !spec.spec) {
    throw new CliError(`spec "${spec.id}": neither a url nor an inline document`)
  }
  const url = spec.spec ? null : refUrl(spec.url, base)
  if (url?.protocol === 'file:') {
    try {
      options.body = await readText(url)
    } catch (err) {
      throw new CliError(`spec "${spec.id}" could not be loaded: ${err.message}`)
    }
  }
  try {
    const loaded = spec.spec
      ? await loadInlineApiModel(spec.spec, options)
      : await loadApiModel(url.href, options)
    for (const warning of loaded.overlays?.warnings ?? []) {
      warnings.push(`spec "${spec.id}": overlay — ${t(`overlay.code.${warning.code}`, warning)}`)
    }
    return { loaded, config: effective }
  } catch (err) {
    if (anyContent && err instanceof SchemaLoadError && err.detail && 'content' in err.detail) {
      const { content, problems } = err.detail
      const loaded = { model: null, source: content, document: content, problems, overlays: null }
      return { loaded, config: effective }
    }
    const cause = err.detail?.cause?.message ?? err.message
    throw new CliError(`spec "${spec.id}" could not be loaded: ${err.code ?? 'error'} — ${cause}`)
  }
}
