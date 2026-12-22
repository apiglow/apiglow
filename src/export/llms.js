import { docsZoneEntries } from '../docs/pages.js'
import { opHash, pageHash, scenarioHash } from '../router.js'
import { scenarioVariables } from '../scenarios/model.js'
import { siteBase, siteRoot } from './site-layout.js'

const MAX_SUMMARY = 280

function oneLine(value) {
  return String(value ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

function leadParagraph(description) {
  const first = String(description ?? '')
    .split(/\n\s*\n/)[0]
    .trim()
  const line = oneLine(first)
  if (line.length <= MAX_SUMMARY) return line
  const cut = line.slice(0, MAX_SUMMARY)
  return `${cut.slice(0, cut.lastIndexOf(' ')) || cut}…`
}

function link(name, url, note) {
  return `- [${name}](${url})${note ? `: ${note}` : ''}`
}

function specNote(overlays, hidden) {
  const caveats = [
    overlays
      ? `this documentation renders it through ${overlays} overlay(s) the file does not carry`
      : null,
    hidden ? `it declares ${hidden} operation(s) this documentation does not list` : null,
  ].filter(Boolean)
  if (!caveats.length) return 'the machine-readable contract'
  return `the machine-readable contract as published — ${caveats.join('; ')}`
}

function trimSlash(url) {
  return String(url ?? '').replace(/\/+$/, '')
}

function hashUrls(base) {
  return {
    op: (id) => `${base}${opHash(id)}`,
    page: (slug) => `${base}${pageHash(slug)}`,
    scenario: (id) => `${base}${scenarioHash(id)}`,
  }
}

function siblingUrl(base, filename) {
  if (!base) return ''
  return `${siteRoot(base)}${filename}`
}

function operationEntry(op, urls) {
  const name =
    op.kind === 'webhook'
      ? `${op.method.toUpperCase()} ${op.name}`
      : `${op.method.toUpperCase()} ${op.path}`
  const note = [op.deprecated ? '(deprecated)' : '', oneLine(op.summary || op.description)]
    .filter(Boolean)
    .join(' ')
  return link(name, urls.op(op.id), note)
}

function docsSections(outline, urls, ungrouped) {
  const links = []
  const sections = new Map()
  const addPage = (title, page) => {
    const line = link(page.title, urls.page(page.slug))
    const lines = sections.get(title)
    if (lines) lines.push(line)
    else sections.set(title, [line])
  }
  for (const entry of outline) {
    if (entry.kind === 'link') {
      links.push(link(entry.title, entry.href))
    } else if (entry.kind === 'page') {
      addPage(ungrouped, entry)
    } else {
      for (const child of entry.entries) {
        if (child.kind === 'link') links.push(link(child.title, child.href))
        else addPage(entry.title, child)
      }
    }
  }
  return { sections: [...sections].map(([title, lines]) => ({ title, lines })), links }
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function workflowEntry(entry, urls) {
  const counts = [
    plural(entry.scenario?.steps?.length ?? 0, 'step'),
    plural(scenarioVariables(entry.scenario).required.length, 'input'),
  ].join(', ')
  const recipe = entry.recipeUrl
    ? ` — the [Arazzo recipe](${entry.recipeUrl}) runs it unchanged in CI.`
    : ''
  return link(entry.title, urls.scenario(entry.id), `${counts}${recipe}`)
}

export function toLlmsText(
  model,
  {
    docsUrl = '',
    baseUrl = '',
    specUrl = '',
    fullUrl = '',
    outline = [],
    overlays = 0,
    scenarios = [],
    urls = null,
  } = {},
) {
  const hidden = model.hiddenOperations ?? 0
  const base = siteBase(docsUrl)
  const linkTo = urls ?? hashUrls(base)
  const lines = [`# ${model.info.title}`]

  const summary = oneLine(model.info.summary) || leadParagraph(model.info.description)
  if (summary) lines.push('', `> ${summary}`)

  const meta = [
    model.info.version && `Version ${model.info.version}`,
    `OpenAPI ${model.sourceVersion}`,
  ]
    .filter(Boolean)
    .join(' — ')
  lines.push('', `${meta}.`)
  if (baseUrl) lines.push('', `Base URL: ${trimSlash(baseUrl)}`)

  const schemes = model.securitySchemes ?? []
  if (schemes.length) {
    const named = schemes.map((scheme) =>
      [scheme.name, scheme.scheme ? `${scheme.type}/${scheme.scheme}` : scheme.type].join(': '),
    )
    lines.push('', `Authentication: ${named.join(', ')}.`)
  }

  const docs = docsSections(docsZoneEntries(outline, 'top'), linkTo, 'Guides')
  const trailingDocs = docsSections(docsZoneEntries(outline, 'bottom'), linkTo, 'Resources')
  for (const section of docs.sections) {
    lines.push('', `## ${section.title}`, '', ...section.lines)
  }

  if (scenarios.length) {
    lines.push('', '## Workflows', '')
    for (const entry of scenarios) lines.push(workflowEntry(entry, linkTo))
  }

  const byId = new Map(model.operations.map((op) => [op.id, op]))
  for (const group of model.groups ?? []) {
    const ops = group.operationIds.map((id) => byId.get(id)).filter(Boolean)
    if (!ops.length) continue
    lines.push('', `## ${group.summary ?? group.tag ?? 'Other operations'}`, '')
    for (const op of ops) lines.push(operationEntry(op, linkTo))
  }

  if (model.webhooks?.length) {
    lines.push('', '## Webhooks', '')
    for (const webhook of model.webhooks) lines.push(operationEntry(webhook, linkTo))
  }

  for (const section of trailingDocs.sections) {
    lines.push('', `## ${section.title}`, '', ...section.lines)
  }

  const reference = [
    link(
      'Full documentation (llms-full.txt)',
      fullUrl || siblingUrl(base, 'llms-full.txt'),
      'every operation with its parameters, schemas and examples',
    ),
    specUrl ? link('OpenAPI specification', specUrl, specNote(overlays, hidden)) : null,
  ].filter(Boolean)
  lines.push('', '## Reference', '', ...reference)

  const optional = [
    ...docs.links,
    ...trailingDocs.links,
    model.externalDocs?.url
      ? link(
          'External documentation',
          model.externalDocs.url,
          oneLine(model.externalDocs.description),
        )
      : null,
    model.info.termsOfService ? link('Terms of service', model.info.termsOfService) : null,
    model.info.license?.url
      ? link(model.info.license.name || 'License', model.info.license.url)
      : null,
  ].filter(Boolean)
  if (optional.length) lines.push('', '## Optional', '', ...optional)

  return `${lines.join('\n')}\n`
}
