import { publishedArazzo } from './arazzo.js'
import { toEndpointMarkdown } from './endpoint-markdown.js'
import { toScenarioMarkdown } from './scenario-markdown.js'
import { serverAddress } from '../openapi/servers.js'

// Without the blank line, `---` under a paragraph parses as a setext heading.
const SEPARATOR = '\n\n---\n\n'

function authBlock(model) {
  const schemes = model.securitySchemes ?? []
  if (!schemes.length) return []
  const lines = ['', '## Authentication', '']
  for (const scheme of schemes) {
    const bits = [scheme.type]
    if (scheme.scheme) bits.push(scheme.scheme)
    if (scheme.in && scheme.paramName) bits.push(`${scheme.in} \`${scheme.paramName}\``)
    if (scheme.bearerFormat) bits.push(scheme.bearerFormat)
    const description = scheme.description?.trim().replaceAll('\n', ' ')
    lines.push(`- \`${scheme.name}\` (${bits.join(', ')})${description ? ` — ${description}` : ''}`)
  }
  const required = model.security ?? []
  if (required.length) {
    lines.push('', 'Applies to every operation unless overridden — one of:', '')
    for (const requirement of required) {
      const names = Object.entries(requirement).map(
        ([name, scopes]) => `\`${name}\`${scopes?.length ? ` (scopes: ${scopes.join(', ')})` : ''}`,
      )
      lines.push(`- ${names.join(' + ') || 'none'}`)
    }
  }
  return lines
}

function workflowBlock(entry, { ops, baseUrl, specUrl }) {
  const markdown = toScenarioMarkdown(entry.scenario, {
    ops,
    baseUrl,
    heading: `Workflow: ${entry.title}`,
  }).trim()
  const recipe = publishedArazzo(entry, { ops, specUrl })
  if (!recipe) return markdown
  return `${markdown}\n\n## Arazzo recipe\n\n\`\`\`json\n${JSON.stringify(recipe, null, 2)}\n\`\`\``
}

function withSource(markdown, url) {
  if (!url) return markdown
  const [heading, ...rest] = markdown.split('\n')
  return [heading, '', `Source: ${url}`, ...rest].join('\n')
}

export function toLlmsFullText(
  model,
  { baseUrl = '', pages = [], scenarios = [], specUrl = '', urls = null } = {},
) {
  const blocks = []
  const sourceOf = (kind, id) => (urls && id ? urls[kind](id) : '')

  const head = [`# ${model.info.title}`]
  const meta = [
    model.info.version && `Version ${model.info.version}`,
    `OpenAPI ${model.sourceVersion}`,
  ]
    .filter(Boolean)
    .join(' — ')
  head.push('', `> ${meta}`)
  if (baseUrl) head.push('', `Base URL: ${String(baseUrl).replace(/\/+$/, '')}`)
  if (model.externalDocs?.url) {
    const label = model.externalDocs.description?.trim()
    head.push('', `More: ${model.externalDocs.url}${label ? ` — ${label}` : ''}`)
  }
  if (model.info.description) head.push('', model.info.description.trim())
  if (model.servers?.length) {
    head.push('', '## Servers', '')
    for (const server of model.servers) {
      const label = [server.name?.trim(), server.description?.trim()].filter(Boolean).join(': ')
      head.push(`- ${serverAddress(server)}${label ? ` — ${label}` : ''}`)
    }
  }
  head.push(...authBlock(model))
  blocks.push(head.join('\n'))

  for (const page of pages) {
    const body = `# Page: ${page.title}\n\n${String(page.content ?? '').trim()}`
    blocks.push(withSource(body, sourceOf('page', page.slug)))
  }

  const ops = [...model.operations, ...(model.webhooks ?? [])]
  for (const entry of scenarios) {
    const block = workflowBlock(entry, { ops, baseUrl, specUrl })
    blocks.push(withSource(block, sourceOf('scenario', entry.id)))
  }

  for (const op of model.operations) {
    blocks.push(withSource(toEndpointMarkdown(op, { baseUrl }).trim(), sourceOf('op', op.id)))
  }

  for (const webhook of model.webhooks ?? []) {
    blocks.push(withSource(toEndpointMarkdown(webhook).trim(), sourceOf('op', webhook.id)))
  }

  return `${blocks.join(SEPARATOR)}\n`
}
