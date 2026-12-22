import { mergeAllOf } from './all-of.js'
import { defaultVariant } from './model.js'
import { sampleValue } from './sample.js'

const MAX_DEPTH = 2
const HARD_DEPTH = 12
const MAX_ITEMS = 2
const INDENT = '  '

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>'

const XML_MEDIA_RE = /^(application|text)\/xml$|\+xml$/i

export function isXmlMedia(mediaType) {
  return XML_MEDIA_RE.test(
    String(mediaType ?? '')
      .split(';')[0]
      .trim(),
  )
}

/**
 * @param {object} schema - normalized node (`model.js`)
 * @returns {string} an XML document, or '' when the schema describes nothing
 */
export function xmlSample(schema, { forResponse = false, declaration = true } = {}) {
  if (!schema || schema.kind === 'never') return ''
  const body = element(rootName(schema), schema, { depth: 0, forResponse })
  if (!body) return ''
  return declaration ? `${XML_DECLARATION}\n${body}` : body
}

function rootName(schema) {
  return schema.xml?.name ?? schema.schemaName ?? 'root'
}

function element(name, schema, ctx, indent = '') {
  if (!schema || schema.circular || ctx.depth > HARD_DEPTH) return ''
  const tag = qualifyName(name, schema)

  if (schema.kind === 'composite') {
    const all = mergeAllOf(schema)
    if (all) return element(name, all, ctx, indent)
    const chosen = defaultVariant(schema)
    const variant = schema.composite.variants[chosen?.index ?? 0]
    if (!variant || variant.circular) return ''
    const merged = { ...variant, xml: schema.xml ?? variant.xml }
    if (chosen && merged.kind === 'object') {
      merged.properties = withDiscriminator(merged, schema.discriminator.propertyName, chosen.key)
    }
    return element(name, merged, ctx, indent)
  }

  if (schema.kind === 'array') return arrayElement(name, schema, ctx, indent)

  if (schema.kind === 'object') {
    if (ctx.depth > MAX_DEPTH) return ''
    const attributes = []
    const children = []
    for (const prop of schema.properties ?? []) {
      const sub = prop.schema
      if (!sub) continue
      if (ctx.forResponse ? sub.writeOnly : sub.readOnly) continue
      const propName = sub.xml?.name ?? prop.name
      if (sub.xml?.nodeType === 'attribute') {
        const value = leafText(sub, ctx)
        if (value !== null) attributes.push(` ${qualifyName(propName, sub)}="${escapeAttr(value)}"`)
        continue
      }
      const child = element(propName, sub, { ...ctx, depth: ctx.depth + 1 }, indent + INDENT)
      if (child) children.push(child)
    }
    const open = `${indent}<${tag}${namespaceAttrs(schema)}${attributes.join('')}`
    if (!children.length) return `${open} />`
    return `${open}>\n${children.join('\n')}\n${indent}</${tag}>`
  }

  const value = leafText(schema, ctx)
  if (value === null) return ''
  const nodeType = schema.xml?.nodeType
  if (nodeType === 'none' || nodeType === 'text') return `${indent}${escapeText(value)}`
  if (nodeType === 'cdata') {
    return `${indent}<![CDATA[${value.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`
  }
  return `${indent}<${tag}${namespaceAttrs(schema)}>${escapeText(value)}</${tag}>`
}

function withDiscriminator(variant, propertyName, key) {
  const properties = (variant.properties ?? []).filter((p) => p.name !== propertyName)
  return [
    ...properties,
    {
      name: propertyName,
      required: true,
      schema: { kind: 'primitive', type: 'string', enum: [key] },
    },
  ]
}

function arrayElement(name, schema, ctx, indent) {
  if (ctx.depth > MAX_DEPTH) return ''
  const items = schema.items ?? schema.contains
  const tupleItems = schema.tupleItems ?? []
  const wrapped = schema.xml?.nodeType === 'element'
  const inner = wrapped ? indent + INDENT : indent
  const itemCtx = { ...ctx, depth: ctx.depth + 1 }
  const rows = tupleItems.length
    ? tupleItems.map((item) => element(item?.xml?.name ?? name, item, itemCtx, inner))
    : Array.from({ length: itemCount(schema) }, () =>
        element(items?.xml?.name ?? name, items, itemCtx, inner),
      )
  const children = rows.filter(Boolean)
  const tag = qualifyName(name, schema)
  if (!children.length) return wrapped ? `${indent}<${tag} />` : ''
  if (!wrapped) return children.join('\n')
  return `${indent}<${tag}${namespaceAttrs(schema)}>\n${children.join('\n')}\n${indent}</${tag}>`
}

function itemCount(schema) {
  return Math.min(Math.max(schema.minItems ?? 1, 1), MAX_ITEMS)
}

function leafText(schema, ctx) {
  const value = sampleValue(schema, { forResponse: ctx.forResponse })
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return null
  return String(value)
}

function qualifyName(name, schema) {
  const prefix = schema?.xml?.prefix
  return prefix ? `${prefix}:${name}` : name
}

function namespaceAttrs(schema) {
  const namespace = schema?.xml?.namespace
  if (!namespace) return ''
  const prefix = schema.xml.prefix
  return ` xmlns${prefix ? `:${prefix}` : ''}="${escapeAttr(namespace)}"`
}

function escapeText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeAttr(value) {
  return escapeText(value).replaceAll('"', '&quot;')
}
