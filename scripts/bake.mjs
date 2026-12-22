import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve as resolvePath } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { hostConfig } from '../src/config.js'
import { publishableUrl } from '../src/env/interpolate.js'
import {
  dedentDocsContent,
  docsPageFormat,
  flattenDocsOutline,
  manifestPages,
  mergeDocsPages,
  resolveDocsOutline,
} from '../src/docs/pages.js'
import { publishedArazzo } from '../src/export/arazzo.js'
import { docsPageBody, toDocsPageMarkdown } from '../src/export/docs-page-markdown.js'
import { toEndpointMarkdown } from '../src/export/endpoint-markdown.js'
import { toLlmsFullText } from '../src/export/llms-full.js'
import { toLlmsText } from '../src/export/llms.js'
import { toScenarioMarkdown } from '../src/export/scenario-markdown.js'
import {
  RECIPE_EXT,
  bakedPath,
  bakedUrl,
  bakedUrls,
  siteBase,
  siteRoot,
} from '../src/export/site-layout.js'
import { toSitemap } from '../src/export/sitemap.js'
import { SNAPSHOT_LABEL_KEYS, toSnapshotHtml } from '../src/export/snapshot-html.js'
import { t, useDictionary } from '../src/i18n/index.js'
import { opHash, overviewHash, pageHash, scenarioHash, setRouteSpecId } from '../src/router.js'
import { publishedScenarios } from '../src/scenarios/loader.js'
import { headFor } from '../src/shell/head.js'
import { normalizeSpecsConfig } from '../src/specs.js'
import { CliError, HAS_SCHEME, catalog, loadSpecModel, readText, refUrl } from './cli-support.mjs'
import { serverUrl } from '../src/openapi/servers.js'

function publishUrl(ref, siteUrl) {
  const value = String(ref ?? '')
  if (!value) return ''
  return HAS_SCHEME.test(value) ? value : new URL(value, siteBase(siteUrl)).href
}

async function docsEntries(raw, base, warnings) {
  if (typeof raw !== 'string') return Array.isArray(raw) ? raw : []
  const url = refUrl(raw, base)
  try {
    return manifestPages(JSON.parse(await readText(url)), url.href)
  } catch (err) {
    warnings.push(`docsPages manifest ${raw} could not be read (${err.message}) — no page from it`)
    return []
  }
}

async function docsBodies(pages, base, warnings) {
  const results = await Promise.all(
    pages.map(async (page) => {
      if (page.content) {
        return { page, text: dedentDocsContent(page.content), format: docsPageFormat(page) }
      }
      if (!page.url) {
        return { page, skipped: `page "${page.slug}" is carried by the host page (contentId)` }
      }
      try {
        return { page, text: await readText(refUrl(page.url, base)), format: docsPageFormat(page) }
      } catch (err) {
        return { page, skipped: `page "${page.slug}" could not be read (${err.message})` }
      }
    }),
  )
  const loaded = []
  for (const result of results) {
    if (result.skipped) warnings.push(`${result.skipped} — not baked`)
    else loaded.push(result)
  }
  return loaded
}

async function bakedScenarios(entries, { ops, base, specId, specUrl, siteUrl, warnings }) {
  const published = await publishedScenarios(entries, {
    ops,
    fetchText: (url) => readText(refUrl(url, base)),
    onSkip: (record) =>
      warnings.push(
        `scenario "${record.id}" could not be loaded (${record.error?.code}) — not baked`,
      ),
  })
  return published.map((entry) => {
    const recipe = publishedArazzo(entry, { ops, specUrl })
    if (!recipe) {
      warnings.push(
        `scenario "${entry.id}": the schema is not published, so a generated recipe would name a source no runner can fetch — no Arazzo recipe baked`,
      )
    }
    return {
      ...entry,
      recipe,
      recipeUrl: recipe
        ? bakedUrl(siteUrl, { kind: 'scenario', id: entry.id, specId }, RECIPE_EXT)
        : '',
    }
  })
}

function firstBaseUrl(model, environments, { specUrl, siteUrl }) {
  const env = environments.find((entry) => entry?.baseUrl)
  const declared = env ? publishableUrl(env.baseUrl, configVariables(env.variables)) : null
  if (declared) return declared
  const server = model.servers?.[0]
  if (!server?.url) return ''
  return serverUrl(server, model.baseUri || specUrl || siteBase(siteUrl))
}

function configVariables(raw) {
  return Object.fromEntries(
    Object.entries(raw && typeof raw === 'object' ? raw : {}).map(([name, entry]) => [
      name,
      entry && typeof entry === 'object'
        ? { value: entry.value, sensitive: entry.sensitive === true }
        : { value: entry },
    ]),
  )
}

async function loadSpec(spec, { config, rootDocsPages, multi, base, siteUrl, language, warnings }) {
  const { loaded, config: effective } = await loadSpecModel(config, spec, { multi, base, warnings })

  const docsPages =
    typeof config.docsPages === 'string' || typeof spec.docsPages === 'string'
      ? mergeDocsPages(rootDocsPages, await docsEntries(spec.docsPages, base, warnings), warnings)
      : effective.docsPages
  const outline = resolveDocsOutline(docsPages, language)
  const pages = await docsBodies(flattenDocsOutline(outline), base, warnings)

  const model = loaded.model
  const ops = [...model.operations, ...model.webhooks]
  const specUrl = spec.url ? publishUrl(spec.url, siteUrl) : ''
  const specId = multi ? spec.id : ''
  const scenarios =
    effective.features.scenarios === false
      ? []
      : await bakedScenarios(effective.scenarios, {
          ops,
          base,
          specId,
          specUrl,
          siteUrl,
          warnings,
        })

  return {
    specId,
    model,
    ops,
    pages,
    outline: bakedOutline(outline, new Set(pages.map(({ page }) => page.slug))),
    scenarios,
    specUrl,
    baseUrl: firstBaseUrl(model, effective.environments, { specUrl, siteUrl }),
    overlays: loaded.overlays?.actions ? loaded.overlays.count : 0,
  }
}

function emitSpec(source, { files, siteUrl, language, labels }) {
  const { specId, model, ops, pages, outline, scenarios, specUrl, baseUrl, overlays } = source
  setRouteSpecId(specId || null)
  const home = siteBase(siteUrl)
  const mdUrls = bakedUrls(siteUrl, { specId, ext: 'md' })
  const llmsUrl = `${siteRoot(siteUrl)}llms.txt`

  const emit = (target, { head, markdown, content = markdown, appHash }) => {
    const hasMirror = typeof markdown === 'string'
    if (hasMirror) files.set(bakedPath(target, 'md'), markdown)
    files.set(
      bakedPath(target, 'html'),
      toSnapshotHtml({
        markdown: content,
        title: head.title,
        description: head.description,
        jsonLd: head.jsonLd,
        canonical: bakedUrl(siteUrl, target, 'html'),
        appUrl: `${home}${appHash}`,
        markdownUrl: hasMirror ? bakedUrl(siteUrl, target, 'md') : '',
        llmsUrl,
        lang: language,
        labels,
      }),
    )
  }

  for (const { page, text, format } of pages) {
    emit(
      { kind: 'page', id: page.slug, specId },
      {
        head: headFor({ type: 'page', page, text, format }, model),
        markdown: toDocsPageMarkdown({ title: page.title, text, format }),
        appHash: pageHash(page.slug),
      },
    )
  }

  for (const entry of scenarios) {
    const target = { kind: 'scenario', id: entry.id, specId }
    if (entry.recipe) {
      files.set(bakedPath(target, RECIPE_EXT), `${JSON.stringify(entry.recipe, null, 2)}\n`)
    }
    emit(target, {
      head: headFor({ type: 'scenario', scenario: entry.scenario, title: entry.title }, model),
      markdown: toScenarioMarkdown(entry.scenario, { ops, baseUrl, heading: entry.title }),
      appHash: scenarioHash(entry.id),
    })
  }

  for (const op of ops) {
    emit(
      { kind: 'op', id: op.id, specId },
      {
        head: headFor({ type: 'op', op }, model),
        markdown: toEndpointMarkdown(op, { baseUrl }),
        appHash: opHash(op.id),
      },
    )
  }

  const index = (urls) =>
    toLlmsText(model, {
      docsUrl: siteUrl,
      baseUrl,
      specUrl,
      outline,
      overlays,
      scenarios,
      urls,
    })
  emit(
    { kind: 'overview', specId },
    {
      head: headFor({ type: 'overview' }, model),
      markdown: null,
      content: index(bakedUrls(siteUrl, { specId, ext: 'html' })),
      appHash: overviewHash(),
    },
  )

  return {
    llms: index(mdUrls),
    llmsFull: toLlmsFullText(model, {
      baseUrl,
      pages: pages.map(({ page, text, format }) => ({
        slug: page.slug,
        title: page.title,
        content: docsPageBody(text, format),
      })),
      scenarios: scenarios.map((entry) => ({ ...entry, arazzo: entry.recipe })),
      specUrl,
      urls: mdUrls,
    }),
    sitemapSource: { specId, model, pages: pages.map(({ page }) => page), scenarios },
  }
}

function bakedOutline(outline, slugs) {
  const kept = (entry) => entry.kind !== 'page' || slugs.has(entry.slug)
  return outline
    .map((entry) =>
      entry.kind === 'group' ? { ...entry, entries: entry.entries.filter(kept) } : entry,
    )
    .filter((entry) => (entry.kind === 'group' ? entry.entries.length > 0 : kept(entry)))
}

export async function bake({
  config: raw,
  base = pathToFileURL(`${process.cwd()}/`),
  siteUrl,
  language = 'en',
} = {}) {
  if (!siteUrl) throw new CliError('--site-url is required: every emitted URL derives from it')
  const config = hostConfig(raw)
  if (config.seo.index === false) {
    throw new CliError('the config says seo: { index: false } — there is nothing to publish')
  }
  useDictionary(language, await catalog(language))
  const labels = Object.fromEntries(
    Object.entries(SNAPSHOT_LABEL_KEYS).map(([name, key]) => [name, t(key)]),
  )

  const warnings = []
  let specsConfig
  try {
    specsConfig = normalizeSpecsConfig(config.openapi)
  } catch (err) {
    throw new CliError(err.message)
  }
  for (const warning of specsConfig.warnings) warnings.push(warning)

  const rootDocsPages = await docsEntries(config.docsPages, base, warnings)

  const files = new Map()
  const llms = []
  const llmsFull = []
  const sitemapSources = []
  for (const spec of specsConfig.specs) {
    const source = await loadSpec(spec, {
      config,
      rootDocsPages,
      multi: specsConfig.multi,
      base,
      siteUrl,
      language,
      warnings,
    })
    const emitted = emitSpec(source, { files, siteUrl, language, labels })
    llms.push(emitted.llms)
    llmsFull.push(emitted.llmsFull)
    sitemapSources.push(emitted.sitemapSource)
  }

  files.set('sitemap.xml', toSitemap(sitemapSources, { siteUrl }))
  files.set('llms.txt', llms.join('\n'))
  files.set('llms-full.txt', llmsFull.join('\n'))
  return { files, warnings }
}

async function writeTree(out, files) {
  const targets = [...files].map(([path, content]) => [resolvePath(out, path), content])
  const dirs = new Set(targets.map(([target]) => dirname(target)))
  await Promise.all([...dirs].map((dir) => mkdir(dir, { recursive: true })))
  await Promise.all(targets.map(([target, content]) => writeFile(target, content, 'utf8')))
}

const USAGE = `Usage: apiglow bake --config <file> --site-url <url> --out <dir> [--language en|fr]

  --config     the JSON config the host page inlines in #api-doc-config
  --site-url   absolute URL of the deployed documentation page
  --out        directory the static tree is written to
  --language   catalog used for the snapshots' chrome (default: en)`

export async function main(args) {
  let values
  try {
    ;({ values } = parseArgs({
      args,
      options: {
        config: { type: 'string' },
        'site-url': { type: 'string' },
        out: { type: 'string' },
        language: { type: 'string', default: 'en' },
        help: { type: 'boolean', default: false },
      },
    }))
  } catch (err) {
    throw new CliError(`${err.message}\n\n${USAGE}`)
  }
  if (values.help) return { stdout: USAGE }
  for (const name of ['config', 'site-url', 'out']) {
    if (!values[name]) throw new CliError(`--${name} is required\n\n${USAGE}`)
  }
  const configPath = resolvePath(values.config)
  let config
  try {
    config = JSON.parse(await readFile(configPath, 'utf8'))
  } catch (err) {
    throw new CliError(`--config ${values.config} could not be read: ${err.message}`)
  }
  const { files, warnings } = await bake({
    config,
    base: pathToFileURL(configPath),
    siteUrl: values['site-url'],
    language: values.language,
  })
  await writeTree(values.out, files)
  return {
    stdout: [
      ...warnings.map((warning) => `warning: ${warning}`),
      `Baked ${files.size} files into ${values.out}`,
    ].join('\n'),
  }
}
