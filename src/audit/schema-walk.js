import { bodyKind } from '../openapi/body-kind.js'
import { pointer } from './pointer.js'
import { subschemas } from './schema-keywords.js'

export const SCHEMA_DEPTH = 24

export function* operationContents(entry) {
  for (const [mediaType, content] of Object.entries(entry.op.requestBody?.content ?? {})) {
    if (!content || typeof content !== 'object') continue
    yield {
      kind: 'request',
      mediaType,
      content,
      dataPath: `${entry.pointer}${pointer('requestBody', 'content', mediaType)}`,
    }
  }
  for (const [status, response] of Object.entries(entry.op.responses ?? {})) {
    for (const [mediaType, content] of Object.entries(response?.content ?? {})) {
      if (!content || typeof content !== 'object') continue
      yield {
        kind: 'response',
        status,
        mediaType,
        content,
        dataPath: `${entry.pointer}${pointer('responses', status, 'content', mediaType)}`,
      }
    }
  }
}

export function carriesFile({ mediaType, content }) {
  return bodyKind({ mediaType, schema: content.schema }) === 'binary'
}

export function collectSchemas(document, operations) {
  const seen = new Set()
  const entries = []

  const visit = (schema, dataPath, op, location, depth = 0) => {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return
    if (depth > SCHEMA_DEPTH || seen.has(schema)) return
    seen.add(schema)
    entries.push({ schema, dataPath, op, location })
    const child = (sub, ...segments) =>
      visit(sub, `${dataPath}${pointer(...segments)}`, op, location, depth + 1)

    for (const [sub, ...segments] of subschemas(schema)) child(sub, ...segments)
  }

  // Components first: a shared schema is then reported where it is defined, not at the first
  // operation using it.
  for (const [name, schema] of Object.entries(document.components?.schemas ?? {})) {
    visit(schema, pointer('components', 'schemas', name), null, `components.schemas.${name}`)
  }

  for (const entry of operations) {
    for (const { param, dataPath } of entry.parameters) {
      visit(param.schema, `${dataPath}/schema`, entry, null)
      for (const [mediaType, content] of Object.entries(param.content ?? {})) {
        visit(content?.schema, `${dataPath}${pointer('content', mediaType, 'schema')}`, entry, null)
      }
    }
    for (const { content, dataPath } of operationContents(entry)) {
      visit(content.schema, `${dataPath}/schema`, entry, null)
      visit(content.itemSchema, `${dataPath}/itemSchema`, entry, null)
    }
    for (const [status, response] of Object.entries(entry.op.responses ?? {})) {
      for (const [name, header] of Object.entries(response?.headers ?? {})) {
        const base = `${entry.pointer}${pointer('responses', status, 'headers', name)}`
        visit(header?.schema, `${base}/schema`, entry, null)
        for (const [mediaType, content] of Object.entries(header?.content ?? {})) {
          visit(content?.schema, `${base}${pointer('content', mediaType, 'schema')}`, entry, null)
        }
      }
    }
  }

  return entries
}
