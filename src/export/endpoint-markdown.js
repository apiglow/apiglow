import { displayableExample } from '../openapi/examples.js'
import { serverAddress } from '../openapi/servers.js'

const MAX_DEPTH = 3

function typeOf(node) {
  if (!node) return 'any'
  if (node.circular) return 'recursive'
  if (node.kind === 'composite') return node.composite.keyword
  if (node.kind === 'never') return 'never'
  let base = node.types
    ? node.types.join(' | ')
    : (node.type ?? (node.kind === 'object' ? 'object' : 'any'))
  if (node.kind === 'array') base = `array<${typeOf(node.items)}>`
  if (node.format) base += ` (${node.format})`
  if (node.nullable) base += ' | null'
  return base
}

function constraintText(s) {
  const parts = []
  if (s.enum) parts.push(`values: ${s.enum.map((v) => JSON.stringify(v)).join(', ')}`)
  if (s.default !== undefined) parts.push(`default: ${JSON.stringify(s.default)}`)
  if (s.minimum !== undefined) parts.push(`min: ${s.minimum}`)
  if (s.maximum !== undefined) parts.push(`max: ${s.maximum}`)
  if (s.minLength !== undefined || s.maxLength !== undefined) {
    parts.push(`length: ${s.minLength ?? 0}–${s.maxLength ?? '∞'}`)
  }
  if (s.pattern) parts.push(`pattern: /${s.pattern}/`)
  if (s.readOnly) parts.push('read-only')
  if (s.writeOnly) parts.push('write-only')
  return parts.join(', ')
}

function oneLine(value) {
  return String(value ?? '')
    .replaceAll('\n', ' ')
    .trim()
}

function bulletFor(name, schema, required, depth) {
  const bits = [typeOf(schema)]
  if (required) bits.push('required')
  let line = `${'  '.repeat(depth)}- \`${name}\` (${bits.join(', ')})`
  const desc = oneLine(schema?.description)
  if (desc) line += ` — ${desc}`
  const constraints = schema ? constraintText(schema) : ''
  if (constraints) line += ` [${constraints}]`
  return line
}

function schemaBullets(schema, depth = 0) {
  if (!schema || depth > MAX_DEPTH || schema.circular) return []
  const lines = []
  if (schema.kind === 'object') {
    for (const prop of schema.properties ?? []) {
      const s = prop.schema
      lines.push(bulletFor(prop.name, s, prop.required, depth))
      if (!s || s.circular) continue
      if (s.kind === 'object' || s.kind === 'composite') lines.push(...schemaBullets(s, depth + 1))
      else if (
        s.kind === 'array' &&
        (s.items?.kind === 'object' || s.items?.kind === 'composite')
      ) {
        lines.push(...schemaBullets(s.items, depth + 1))
      }
    }
  } else if (schema.kind === 'composite') {
    schema.composite.variants.forEach((variant, i) => {
      const name = variant?.title ?? variant?.schemaName
      const label = `${schema.composite.keyword} variant ${i + 1}${name ? `: ${name}` : ''}`
      lines.push(`${'  '.repeat(depth)}- ${label} (${typeOf(variant)})`)
      lines.push(...schemaBullets(variant, depth + 1))
    })
  } else if (schema.kind === 'array') {
    lines.push(...schemaBullets(schema.items, depth))
  }
  return lines
}

function exampleBlock(content) {
  const example = displayableExample(content.examples)
  if (!example) return []
  const value =
    typeof example.value === 'string' ? example.value : JSON.stringify(example.value, null, 2)
  return ['', 'Example:', '', '```json', value, '```']
}

function contentBlock(content) {
  const lines = []
  if (content.itemSchema) {
    lines.push('Stream item:', '')
    const itemBullets = schemaBullets(content.itemSchema)
    lines.push(...(itemBullets.length ? itemBullets : [`Type: ${typeOf(content.itemSchema)}`]), '')
  }
  if (!content.itemSchema || content.schema?.kind !== 'any') {
    const bullets = schemaBullets(content.schema)
    lines.push(
      ...(bullets.length ? bullets : content.schema ? [`Type: ${typeOf(content.schema)}`] : []),
    )
  }
  return [...lines, ...exampleBlock(content)]
}

export function toEndpointMarkdown(op, { baseUrl = '' } = {}) {
  const lines = []
  if (op.kind === 'webhook') {
    lines.push(`# Webhook: ${op.summary || op.name}`)
    lines.push(
      '',
      `> Event "${op.name}" sent by the API to your webhook endpoint via ${op.method.toUpperCase()}.`,
    )
  } else {
    lines.push(`# ${op.summary || `${op.method.toUpperCase()} ${op.path}`}`)
    lines.push('')
    const base = String(baseUrl ?? '').replace(/\/+$/, '')
    lines.push('```http')
    lines.push(`${op.method.toUpperCase()} ${base}${op.path}`)
    lines.push('```')
  }
  if (op.deprecated) lines.push('', '> Deprecated')

  const meta = []
  if (op.operationId) meta.push(`- Operation ID: \`${op.operationId}\``)
  if (op.tags?.length) meta.push(`- Tags: ${op.tags.join(', ')}`)
  if (op.externalDocs?.url) {
    const label = oneLine(op.externalDocs.description)
    meta.push(`- More: ${op.externalDocs.url}${label ? ` — ${label}` : ''}`)
  }
  if (meta.length) lines.push('', ...meta)

  if (op.description) lines.push('', op.description.trim())

  if (op.servers?.length) {
    lines.push('', '## Servers', '', 'These override the base URL above for this operation:', '')
    for (const server of op.servers) {
      const label = [oneLine(server.name), oneLine(server.description)].filter(Boolean).join(': ')
      lines.push(`- ${serverAddress(server)}${label ? ` — ${label}` : ''}`)
    }
  }

  if (op.security) {
    lines.push('', '## Authentication', '')
    if (!op.security.length) {
      lines.push('None — this operation explicitly opts out of the document-wide requirement.')
    } else {
      lines.push('One of the following (each line = every scheme in it):', '')
      for (const requirement of op.security) {
        const schemes = Object.entries(requirement).map(
          ([name, scopes]) =>
            `\`${name}\`${scopes?.length ? ` (scopes: ${scopes.join(', ')})` : ''}`,
        )
        lines.push(`- ${schemes.join(' + ') || 'none'}`)
      }
    }
  }

  const LOCATION_TITLE = {
    path: 'Path parameters',
    query: 'Query parameters',
    querystring: 'Query string',
    header: 'Header parameters',
    cookie: 'Cookie parameters',
  }
  for (const [location, title] of Object.entries(LOCATION_TITLE)) {
    const params = op.parameters.filter((p) => p.in === location)
    if (!params.length) continue
    lines.push('', `## ${title}`, '')
    for (const p of params) {
      let line = bulletFor(p.name, p.schema, p.required, 0)
      const desc = oneLine(p.description)
      if (desc && !line.includes(desc)) line += ` — ${desc}`
      lines.push(line)
    }
  }

  for (const content of op.requestBody?.contents ?? []) {
    lines.push(
      '',
      `## Request body — \`${content.mediaType}\`${op.requestBody.required ? ' (required)' : ''}`,
      '',
    )
    if (op.requestBody.description) lines.push(oneLine(op.requestBody.description), '')
    lines.push(...contentBlock(content))
  }

  if (op.responses?.length) {
    lines.push('', '## Responses')
    for (const response of op.responses) {
      const desc = response.summary ? oneLine(response.summary) : oneLine(response.description)
      lines.push('', `### ${response.status}${desc ? ` — ${desc}` : ''}`)
      if (response.headers?.length) {
        lines.push('', 'Headers:', '')
        for (const h of response.headers) {
          lines.push(
            `- \`${h.name}\` (${typeOf(h.schema)})${oneLine(h.description) ? ` — ${oneLine(h.description)}` : ''}`,
          )
        }
      }
      for (const content of response.contents ?? []) {
        lines.push('', `Body \`${content.mediaType}\`:`, '')
        lines.push(...contentBlock(content))
      }
    }
  }

  if (op.callbacks?.length) {
    lines.push('', '## Callbacks')
    for (const callback of op.callbacks) {
      for (const { expression, operations } of callback.expressions) {
        for (const cbOp of operations) {
          lines.push('', `### ${callback.name} — ${cbOp.method.toUpperCase()} ${expression}`)
          if (cbOp.description) lines.push('', oneLine(cbOp.description))
          for (const content of cbOp.requestBody?.contents ?? []) {
            lines.push('', `Payload \`${content.mediaType}\`:`, '')
            lines.push(...contentBlock(content))
          }
          if (cbOp.responses?.length) {
            lines.push('', 'Expected responses from your server:', '')
            for (const response of cbOp.responses) {
              lines.push(
                `- ${response.status}${oneLine(response.description) ? ` — ${oneLine(response.description)}` : ''}`,
              )
            }
          }
        }
      }
    }
  }

  lines.push('')
  return lines.join('\n')
}
