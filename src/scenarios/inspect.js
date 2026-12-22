import { statusMatches } from './evaluate.js'
import { pointerFrom, unescapePointerToken } from './pointer.js'

const PREVIEW_MAX = 60

export function responseLeaves(value, { maxRows = 150, maxDepth = 6 } = {}) {
  const rows = []
  let truncated = false

  const walk = (node, segments, depth) => {
    if (truncated) return
    const entries = Array.isArray(node)
      ? node.map((item, index) => [String(index), item])
      : Object.entries(node)
    for (const [key, child] of entries) {
      if (rows.length >= maxRows) {
        truncated = true
        return
      }
      const path = [...segments, key]
      const container = child !== null && typeof child === 'object'
      rows.push({
        pointer: pointerFrom(path),
        label: key,
        depth,
        container,
        preview: preview(child),
      })
      if (container && depth + 1 < maxDepth) walk(child, path, depth + 1)
    }
  }

  if (value === null || typeof value !== 'object') return { rows, truncated }
  walk(value, [], 0)
  return { rows, truncated }
}

function preview(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `[${value.length}]`
  if (typeof value === 'object') return `{${Object.keys(value).length}}`
  const asText = typeof value === 'string' ? `"${value}"` : String(value)
  return asText.length > PREVIEW_MAX ? `${asText.slice(0, PREVIEW_MAX)}…` : asText
}

const COMPOSITE_MAX = 12

export function schemaLeaves(schema, { maxRows = 150, maxDepth = 6 } = {}) {
  const rows = []
  let truncated = false

  const walk = (node, segments, depth) => {
    if (truncated) return
    for (const entry of childEntries(node)) {
      if (rows.length >= maxRows) {
        truncated = true
        return
      }
      const child = effective(entry.schema)
      const container = child?.kind === 'object' || child?.kind === 'array'
      const path = [...segments, entry.key]
      rows.push({
        pointer: entry.dynamic ? null : pointerFrom(path),
        label: entry.key,
        depth,
        container,
        preview: schemaTypeLabel(child),
        required: entry.required === true,
        dynamic: entry.dynamic === true,
      })
      if (entry.dynamic || child?.circular) continue
      if (container && depth + 1 < maxDepth) walk(child, path, depth + 1)
    }
  }

  const root = effective(schema)
  if (!root) return { rows, truncated }
  walk(root, [], 0)
  return { rows, truncated }
}

function childEntries(node) {
  if (node?.kind === 'object') {
    const entries = (node.properties ?? []).map((prop) => ({
      key: prop.name,
      schema: prop.schema,
      required: prop.required,
    }))
    if (node.additionalProperties) {
      entries.push({
        key: '*',
        schema: typeof node.additionalProperties === 'object' ? node.additionalProperties : null,
        dynamic: true,
      })
    }
    return entries
  }
  if (node?.kind === 'array') {
    if (node.tupleItems?.length)
      return node.tupleItems.map((schema, i) => ({ key: String(i), schema }))
    return node.items ? [{ key: '0', schema: node.items }] : []
  }
  return []
}

function effective(schema, guard = 0) {
  if (schema?.kind !== 'composite' || guard > COMPOSITE_MAX) return schema ?? null
  const { keyword, variants } = schema.composite
  const resolved = (variants ?? []).map((variant) => effective(variant, guard + 1)).filter(Boolean)
  if (!resolved.length) return null
  if (keyword === 'allOf') {
    const objects = resolved.filter((variant) => variant.kind === 'object')
    if (!objects.length) return resolved[0]
    const seen = new Set()
    const properties = []
    for (const object of objects) {
      for (const prop of object.properties ?? []) {
        if (seen.has(prop.name)) continue
        seen.add(prop.name)
        properties.push(prop)
      }
    }
    return {
      kind: 'object',
      type: 'object',
      schemaName: schema.schemaName ?? objects.find((object) => object.schemaName)?.schemaName,
      properties,
      additionalProperties: objects.find((object) => object.additionalProperties)
        ?.additionalProperties,
    }
  }
  return resolved.length > 1 ? { ...resolved[0], variantCount: resolved.length } : resolved[0]
}

function schemaTypeLabel(schema) {
  const node = effective(schema)
  if (!node) return 'any'
  if (node.circular) return '↻'
  let label
  if (node.enum?.length) {
    label = node.enum
      .map((value) => (typeof value === 'string' ? `"${value}"` : String(value)))
      .join(' | ')
  } else if (node.kind === 'object') {
    label = node.schemaName ?? 'object'
  } else if (node.kind === 'array') {
    const item = effective(node.items)
    label = item?.schemaName ? `${item.schemaName}[]` : `${item?.type ?? 'any'}[]`
  } else {
    label = node.type ?? 'any'
    if (node.format) label += ` (${node.format})`
  }
  if (node.nullable) label += ' | null'
  if (node.variantCount > 1) label += ` · 1/${node.variantCount}`
  return label.length > PREVIEW_MAX ? `${label.slice(0, PREVIEW_MAX)}…` : label
}

export function chainableResponses(op) {
  return (op?.responses ?? [])
    .map((response) => ({
      status: String(response.status),
      contents: (response.contents ?? []).filter((content) => content.schema),
      headers: (response.headers ?? []).map((header) => ({
        name: header.name,
        required: header.required === true,
        preview: schemaTypeLabel(header.schema),
      })),
    }))
    .filter((response) => response.contents.length || response.headers.length)
}

export function preferredResponse(responses, expectedStatus) {
  if (!responses?.length) return null
  const wanted =
    expectedStatus === undefined || expectedStatus === null ? '' : String(expectedStatus)
  return (
    (wanted ? responses.find((r) => r.status === wanted) : null) ??
    (wanted ? responses.find((r) => statusMatches(wanted, Number(r.status))) : null) ??
    responses.find((r) => /^2\d\d$/.test(r.status)) ??
    responses.find((r) => /^2xx$/i.test(r.status)) ??
    responses.find((r) => r.status === 'default') ??
    responses[0]
  )
}

export function variableNameFor(pointer, fallback = 'value') {
  const last = unescapePointerToken(
    String(pointer ?? '')
      .split('/')
      .pop(),
  )
  const camel = last
    .replace(/[^\w.-]+/g, ' ')
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part, index) => (index === 0 ? part : part[0].toUpperCase() + part.slice(1)))
    .join('')
  if (!camel || /^\d+$/.test(camel)) {
    const parent = String(pointer ?? '')
      .split('/')
      .slice(0, -1)
      .join('/')
    return parent ? variableNameFor(parent, fallback) : fallback
  }
  return camel
}
