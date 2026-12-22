import { unescapePointerToken } from '../scenarios/pointer.js'
import { compileHideRules, HIDE_EXTENSION } from './hide.js'
import { HTTP_METHODS } from './methods.js'

export const listOf = (value) => (Array.isArray(value) ? value : [])

const objectsOf = (value) =>
  listOf(value).filter((param) => param !== null && typeof param === 'object')

export function* pathItemOperations(pathItem) {
  for (const method of HTTP_METHODS) {
    if (pathItem[method] && typeof pathItem[method] === 'object') yield [method, pathItem[method]]
  }
  const additional = pathItem.additionalOperations
  if (!additional || typeof additional !== 'object') return
  for (const [name, op] of Object.entries(additional)) {
    const method = String(name).toLowerCase()
    if (!op || typeof op !== 'object' || HTTP_METHODS.includes(method)) continue
    yield [method, op, String(name)]
  }
}

export function normalizeDocument(raw, { hide, baseUri, documentUrl } = {}) {
  const hidden = compileHideRules(hide)
  const hiddenTags = new Set(
    listOf(raw.tags)
      .filter((tag) => tag?.[HIDE_EXTENSION] === true)
      .map((tag) => tag.name),
  )
  const isHidden = (path, method, op, id) => {
    if (op[HIDE_EXTENSION] === true) return true
    const tags = listOf(op.tags)
    if (tags.some((name) => hiddenTags.has(name))) return true
    return hidden({ id, operationId: op.operationId, method, path, tags })
  }

  const ctx = {
    seen: new Map(),
    building: new Set(),
    // ref-parser replaces a `$ref` with the component object itself: its identity is the only
    // trace left of the name.
    componentNames: new Map(
      Object.entries(raw.components?.schemas ?? {})
        .filter(([, schema]) => schema && typeof schema === 'object')
        .map(([name, schema]) => [schema, name]),
    ),
    allOfChildren: reverseAllOf(raw),
    links: [],
    linkBase: linkBase(baseUri ?? documentUrl ?? globalThis.location?.href),
  }

  let hiddenOperations = 0

  const operations = []
  for (const [path, pathItem] of Object.entries(raw.paths ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue
    if (pathItem[HIDE_EXTENSION] === true) {
      hiddenOperations += [...pathItemOperations(pathItem)].length
      continue
    }
    const pathParams = objectsOf(pathItem.parameters).map((p) => normalizeParameter(p, ctx))
    const pathServers = objectsOf(pathItem.servers).length
      ? objectsOf(pathItem.servers).map((server) => normalizeServer(server, ctx.linkBase))
      : null
    for (const [method, op, verb] of pathItemOperations(pathItem)) {
      if (isHidden(path, method, op, operationKey(path, method, op))) {
        hiddenOperations += 1
        continue
      }
      operations.push(
        withVerb(normalizeOperation(path, method, op, pathParams, ctx, 0, pathServers), verb),
      )
    }
  }

  const webhooks = []
  for (const [name, pathItem] of Object.entries(raw.webhooks ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue
    if (pathItem[HIDE_EXTENSION] === true) {
      hiddenOperations += [...pathItemOperations(pathItem)].length
      continue
    }
    const pathParams = objectsOf(pathItem.parameters).map((p) => normalizeParameter(p, ctx))
    for (const [method, op, verb] of pathItemOperations(pathItem)) {
      if (isHidden(name, method, op, webhookKey(name, method, op))) {
        hiddenOperations += 1
        continue
      }
      webhooks.push(withVerb(normalizeWebhook(name, method, op, pathParams, ctx), verb))
    }
  }

  resolveLinkTargets(ctx.links, raw, [...operations, ...webhooks])

  const tags = collectTags(raw, operations, hiddenTags, ctx.linkBase)
  attachLabels(tags, [...operations, ...webhooks])

  return prune({
    sourceVersion: String(raw.openapi),
    convertedFrom: textOrUndefined(raw['x-converted-from']),
    sourceDialect: typeof raw.jsonSchemaDialect === 'string' ? raw.jsonSchemaDialect : undefined,
    baseUri: baseUri ?? undefined,
    linkBase: ctx.linkBase ?? undefined,
    info: normalizeInfo(raw.info, ctx.linkBase),
    externalDocs: normalizeExternalDocs(raw.externalDocs, ctx.linkBase),
    servers: objectsOf(raw.servers).map((server) => normalizeServer(server, ctx.linkBase)),
    tags,
    groups: buildGroups(tags, operations),
    operations,
    webhooks,
    hiddenOperations: hiddenOperations || undefined,
    securitySchemes: Object.entries(raw.components?.securitySchemes ?? {})
      .filter(([, scheme]) => scheme !== null && typeof scheme === 'object')
      .map(([name, scheme]) => normalizeSecurityScheme(name, scheme, ctx.linkBase)),
    security: raw.security ?? [],
  })
}

function normalizeInfo(raw, base) {
  const info = raw && typeof raw === 'object' ? raw : {}
  const contact = info.contact && typeof info.contact === 'object' ? info.contact : null
  const license = info.license && typeof info.license === 'object' ? info.license : null
  const identifier = textOrUndefined(license?.identifier)
  return prune({
    title: scalarText(info.title) ?? '',
    version: scalarText(info.version) ?? '',
    summary: scalarText(info.summary),
    description: scalarText(info.description),
    termsOfService: externalUrl(info.termsOfService, base),
    contact: contact
      ? orUndefined({
          name: textOrUndefined(contact.name),
          url: externalUrl(contact.url, base),
          email: textOrUndefined(contact.email),
        })
      : undefined,
    license: license
      ? orUndefined({
          name: textOrUndefined(license.name),
          identifier,
          url: identifier ? undefined : externalUrl(license.url, base),
        })
      : undefined,
  })
}

function normalizeExternalDocs(raw, base) {
  if (!raw || typeof raw !== 'object') return undefined
  const url = externalUrl(raw.url, base)
  return url ? prune({ description: textOrUndefined(raw.description), url }) : undefined
}

const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:/i

// http(s) only: a `javascript:` URL would run from a rendered link or from the OAuth redirect.
function externalUrl(value, base = null) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const text = value.trim()
  try {
    const url = new URL(text, 'https://schema.invalid/')
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return base && !ABSOLUTE_URL.test(text) ? new URL(text, base).href : text
  } catch {
    return undefined
  }
}

function linkBase(candidate) {
  try {
    const url = new URL(candidate, globalThis.location?.href)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

function scalarText(value) {
  if (typeof value === 'string') return value
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined
}

function textOrUndefined(value) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function orUndefined(obj) {
  prune(obj)
  return Object.keys(obj).length ? obj : undefined
}

// Keyed by object: once dereferenced, a child's `allOf` entry is the parent object itself.
function reverseAllOf(raw) {
  const index = new Map()
  for (const [name, schema] of Object.entries(raw.components?.schemas ?? {})) {
    for (const part of listOf(schema?.allOf)) {
      if (!part || typeof part !== 'object') continue
      if (!index.has(part)) index.set(part, [])
      index.get(part).push(name)
    }
  }
  return index
}

function collectTags(raw, operations, hiddenTags, base) {
  const seen = new Set()
  const tags = []
  for (const tag of objectsOf(raw.tags)) {
    if (seen.has(tag.name) || hiddenTags.has(tag.name)) continue
    seen.add(tag.name)
    tags.push(
      prune({
        name: tag.name,
        summary: textOrUndefined(tag.summary),
        description: tag.description,
        parent: textOrUndefined(tag.parent),
        kind: textOrUndefined(tag.kind),
        externalDocs: normalizeExternalDocs(tag.externalDocs, base),
      }),
    )
  }
  for (const op of operations) {
    for (const name of op.tags) {
      if (seen.has(name)) continue
      seen.add(name)
      tags.push({ name })
    }
  }
  return tags
}

function isNavTag(tag) {
  return !tag.kind || tag.kind === 'nav'
}

function buildGroups(tags, operations) {
  const declared = new Map(tags.map((tag) => [tag.name, tag]))
  const groups = new Map()
  for (const tag of tags) {
    if (isNavTag(tag)) {
      groups.set(
        tag.name,
        prune({
          tag: tag.name,
          summary: tag.summary,
          description: tag.description,
          externalDocs: tag.externalDocs,
          operationIds: [],
        }),
      )
    }
  }
  const untagged = []
  for (const op of operations) {
    const navTags = op.tags.filter((name) => groups.has(name))
    if (!navTags.length) {
      untagged.push(op.id)
      continue
    }
    for (const name of navTags) groups.get(name).operationIds.push(op.id)
  }

  const parentOf = (name) => {
    const parent = declared.get(name)?.parent
    return groups.has(parent) ? parent : undefined
  }
  const cyclic = (name) => {
    const seen = new Set([name])
    for (let above = parentOf(name); above; above = parentOf(above)) {
      if (seen.has(above)) return true
      seen.add(above)
    }
    return false
  }
  const parents = new Map()
  const children = new Map()
  const roots = []
  for (const name of groups.keys()) {
    const parent = cyclic(name) ? undefined : parentOf(name)
    if (!parent) {
      roots.push(name)
      continue
    }
    parents.set(name, parent)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(name)
  }

  const populated = new Set()
  for (const [name, group] of groups) {
    if (!group.operationIds.length) continue
    for (let up = name; up && !populated.has(up); up = parents.get(up)) populated.add(up)
  }

  const list = []
  const stack = [...roots].reverse()
  while (stack.length) {
    const name = stack.pop()
    if (!populated.has(name)) continue
    const group = groups.get(name)
    const parent = parents.get(name)
    if (parent) group.parent = parent
    list.push(group)
    const kids = children.get(name) ?? []
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i])
  }
  if (untagged.length) list.push({ tag: null, operationIds: untagged })
  return list
}

function attachLabels(tags, operations) {
  const labels = new Map(tags.filter((tag) => !isNavTag(tag)).map((tag) => [tag.name, tag]))
  if (!labels.size) return
  for (const op of operations) {
    const own = op.tags.map((name) => labels.get(name)).filter(Boolean)
    if (own.length) op.labels = own
  }
}

export function operationKey(path, method, op) {
  return op.operationId || `${method}-${slugify(path)}`
}

export function webhookKey(name, method, op) {
  return op.operationId || `webhook-${method}-${slugify(name)}`
}

function normalizeOperation(path, method, op, pathParams, ctx, cbDepth = 0, pathServers = null) {
  const parameters = [...pathParams]
  for (const rawParam of objectsOf(op.parameters)) {
    const param = normalizeParameter(rawParam, ctx)
    const idx = parameters.findIndex((p) => p.name === param.name && p.in === param.in)
    if (idx >= 0) parameters[idx] = param
    else parameters.push(param)
  }
  return prune({
    id: operationKey(path, method, op),
    operationId: op.operationId,
    method,
    path,
    summary: op.summary,
    description: op.description,
    deprecated: op.deprecated === true || undefined,
    externalDocs: normalizeExternalDocs(op.externalDocs, ctx.linkBase),
    tags: listOf(op.tags),
    parameters,
    requestBody: op.requestBody ? normalizeRequestBody(op.requestBody, ctx) : null,
    responses: normalizeResponses(op.responses, ctx),
    // One level only: a circular `$ref` would make nested callbacks infinite.
    callbacks: cbDepth === 0 ? normalizeCallbacks(op.callbacks, ctx) : undefined,
    // `null` inherits the global `security`, `[]` disables authentication: never merge the two.
    security: op.security ?? null,
    servers: objectsOf(op.servers).length
      ? objectsOf(op.servers).map((server) => normalizeServer(server, ctx.linkBase))
      : pathServers,
  })
}

function withVerb(operation, verb) {
  if (verb) operation.verb = verb
  return operation
}

function normalizeWebhook(name, method, op, pathParams, ctx) {
  const webhook = normalizeOperation(name, method, op, pathParams, ctx)
  webhook.id = webhookKey(name, method, op)
  webhook.kind = 'webhook'
  webhook.name = name
  return webhook
}

function normalizeCallbacks(raw, ctx) {
  if (!raw || typeof raw !== 'object') return undefined
  const callbacks = []
  for (const [name, expressions] of Object.entries(raw)) {
    if (!expressions || typeof expressions !== 'object') continue
    const list = []
    for (const [expression, pathItem] of Object.entries(expressions)) {
      if (!pathItem || typeof pathItem !== 'object') continue
      const pathParams = objectsOf(pathItem.parameters).map((p) => normalizeParameter(p, ctx))
      const operations = [...pathItemOperations(pathItem)].map(([m, op, verb]) =>
        withVerb(normalizeOperation(expression, m, op, pathParams, ctx, 1), verb),
      )
      if (operations.length) list.push({ expression, operations })
    }
    if (list.length) callbacks.push({ name, expressions: list })
  }
  return callbacks.length ? callbacks : undefined
}

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizeParameter(raw, ctx) {
  const viaContent = raw.content ? Object.entries(raw.content)[0] : null
  const schemaRaw = raw.schema ?? viaContent?.[1]?.schema
  const style = raw.style ?? (raw.in === 'query' || raw.in === 'cookie' ? 'form' : 'simple')
  return prune({
    name: raw.name,
    in: raw.in,
    style,
    explode: raw.explode === undefined ? style === 'form' : raw.explode === true,
    allowReserved: raw.allowReserved === true || undefined,
    allowEmptyValue: raw.allowEmptyValue === true || undefined,
    required: raw.in === 'path' ? true : raw.required === true,
    deprecated: raw.deprecated === true || undefined,
    description: raw.description,
    schema: normalizeSchema(schemaRaw, ctx),
    examples: normalizeExamples(raw, schemaRaw, ctx.linkBase),
    mediaType: viaContent?.[0],
  })
}

function normalizeRequestBody(raw, ctx) {
  return prune({
    description: raw.description,
    required: raw.required === true,
    contents: normalizeContent(raw.content, ctx),
  })
}

function normalizeContent(content, ctx) {
  return Object.entries(content ?? {}).map(([mediaType, mt]) =>
    prune({
      mediaType,
      schema: normalizeSchema(mt?.schema, ctx),
      itemSchema: mt?.itemSchema !== undefined ? normalizeSchema(mt.itemSchema, ctx) : undefined,
      examples: normalizeExamples(mt, mt?.schema, ctx.linkBase),
      ...normalizeEncodings(mt, ctx),
    }),
  )
}

function normalizeEncodings(mt, ctx) {
  const encoding = mt?.encoding && typeof mt.encoding === 'object' ? mt.encoding : null
  const encodings = encoding
    ? Object.entries(encoding)
        .filter(([, e]) => e && typeof e === 'object')
        .map(([property, e]) => ({ property, ...normalizeEncoding(e, ctx) }))
    : []
  const prefix = Array.isArray(mt?.prefixEncoding)
    ? mt.prefixEncoding.map((e) => normalizeEncoding(e, ctx))
    : []
  return prune({
    encodings: encodings.length ? encodings : undefined,
    prefixEncoding: prefix.length ? prefix : undefined,
    itemEncoding:
      mt?.itemEncoding && typeof mt.itemEncoding === 'object'
        ? normalizeEncoding(mt.itemEncoding, ctx)
        : undefined,
  })
}

function normalizeEncoding(raw, ctx) {
  const style = raw.style ?? 'form'
  return prune({
    contentType: textOrUndefined(raw.contentType),
    style,
    explode: raw.explode === undefined ? style === 'form' : raw.explode === true,
    allowReserved: raw.allowReserved === true || undefined,
    headers: normalizeEncodingHeaders(raw.headers, ctx),
  })
}

function normalizeEncodingHeaders(raw, ctx) {
  const headers = Object.entries(raw && typeof raw === 'object' ? raw : {})
    .filter(([name, h]) => h && typeof h === 'object' && name.toLowerCase() !== 'content-type')
    .map(([name, h]) => {
      const schema = normalizeSchema(h.schema, ctx)
      const examples = normalizeExamples(h, h.schema, ctx.linkBase)
      return prune({
        name,
        description: h.description,
        required: h.required === true || undefined,
        schema,
        value: firstDefined(examples[0]?.value, schema.default),
      })
    })
  return headers.length ? headers : undefined
}

function normalizeResponses(raw, ctx) {
  return Object.entries(raw ?? {}).map(([status, r]) =>
    prune({
      status,
      summary: r?.summary,
      description: r?.description ?? '',
      headers: Object.entries(r?.headers ?? {}).map(([name, h]) =>
        prune({
          name,
          description: h?.description,
          required: h?.required === true || undefined,
          schema: normalizeSchema(h?.schema, ctx),
        }),
      ),
      contents: normalizeContent(r?.content, ctx),
      links: normalizeLinks(r?.links, ctx),
    }),
  )
}

function normalizeLinks(raw, ctx) {
  if (!raw || typeof raw !== 'object') return undefined
  const links = []
  for (const [name, link] of Object.entries(raw)) {
    if (!link || typeof link !== 'object') continue
    const parameters = Object.entries(
      link.parameters && typeof link.parameters === 'object' ? link.parameters : {},
    ).map(([key, value]) => ({ name: key, expression: expressionText(value) }))
    const entry = prune({
      name,
      description: link.description,
      operationId: textOrUndefined(link.operationId),
      operationRef: textOrUndefined(link.operationRef),
      targetId: null,
      parameters: parameters.length ? parameters : undefined,
      requestBody: link.requestBody !== undefined ? expressionText(link.requestBody) : undefined,
      server:
        link.server && typeof link.server === 'object'
          ? normalizeServer(link.server, ctx.linkBase)
          : undefined,
    })
    ctx.links?.push(entry)
    links.push(entry)
  }
  return links.length ? links : undefined
}

function expressionText(value) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function resolveLinkTargets(links, raw, operations) {
  if (!links.length) return
  const ids = new Set(operations.map((op) => op.id))
  let byObject = null
  for (const link of links) {
    if (link.operationId) {
      if (ids.has(link.operationId)) link.targetId = link.operationId
      continue
    }
    if (!link.operationRef?.startsWith('#/')) continue
    const target = pointerTarget(raw, link.operationRef)
    if (!target || typeof target !== 'object') continue
    byObject ??= indexOperationObjects(raw)
    const id = byObject.get(target)
    if (id !== undefined && ids.has(id)) link.targetId = id
  }
}

function indexPathItems(index, container, keyOf) {
  for (const [name, pathItem] of Object.entries(container ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue
    for (const [method, op] of pathItemOperations(pathItem)) {
      index.set(op, keyOf(name, method, op))
    }
  }
}

function indexOperationObjects(raw) {
  const index = new Map()
  indexPathItems(index, raw.paths, operationKey)
  indexPathItems(index, raw.webhooks, webhookKey)
  return index
}

// The pointer is a URI fragment: percent-decode before unescaping `~1` and `~0`.
export function pointerTarget(raw, ref) {
  let node = raw
  for (const segment of ref.slice(2).split('/')) {
    if (!node || typeof node !== 'object') return null
    let key = segment
    try {
      key = decodeURIComponent(segment)
    } catch {
      // A stray `%` is not an escape: the segment is taken literally.
    }
    node = node[unescapePointerToken(key)]
  }
  return node
}

function normalizeExamples(container, schemaRaw, base) {
  if (
    container?.examples &&
    typeof container.examples === 'object' &&
    !Array.isArray(container.examples)
  ) {
    return Object.entries(container.examples).map(([name, ex]) =>
      prune({
        name,
        summary: ex?.summary,
        description: ex?.description,
        value:
          exampleKind(ex) === 'external'
            ? externalUrl(ex.externalValue, base)
            : firstDefined(ex?.value, ex?.dataValue, ex?.serializedValue),
        kind: exampleKind(ex),
      }),
    )
  }
  if (container?.example !== undefined) return [{ value: container.example }]
  if (schemaRaw && typeof schemaRaw === 'object') {
    if (Array.isArray(schemaRaw.examples)) return schemaRaw.examples.map((value) => ({ value }))
    if (schemaRaw.example !== undefined) return [{ value: schemaRaw.example }]
  }
  return []
}

// Same order as `firstDefined` above: the kind must describe the value that was kept.
function exampleKind(ex) {
  if (ex?.value !== undefined) return undefined
  if (ex?.dataValue !== undefined) return 'data'
  if (ex?.serializedValue !== undefined) return 'serialized'
  if (ex?.externalValue !== undefined) return 'external'
  return undefined
}

function firstDefined(...values) {
  for (const value of values) if (value !== undefined) return value
  return undefined
}

// `url` stays a template: its variables are substituted before it is resolved against `base`.
function normalizeServer(raw, base) {
  return prune({
    name: raw.name,
    url: raw.url,
    base: base ?? undefined,
    description: raw.description,
    variables: Object.entries(raw.variables ?? {}).map(([name, v]) =>
      prune({ name, default: v?.default, enum: v?.enum, description: v?.description }),
    ),
  })
}

function normalizeSecurityScheme(name, raw, base) {
  return prune({
    name,
    type: raw.type,
    scheme: typeof raw.scheme === 'string' ? raw.scheme.toLowerCase() : undefined,
    bearerFormat: raw.bearerFormat,
    in: raw.in,
    paramName: raw.name,
    description: raw.description,
    openIdConnectUrl: externalUrl(raw.openIdConnectUrl, base),
    deprecated: raw.deprecated === true || undefined,
    oauth2MetadataUrl: externalUrl(raw.oauth2MetadataUrl, base),
    flows: raw.flows
      ? Object.entries(raw.flows).map(([key, flow]) =>
          prune({
            key,
            authorizationUrl: externalUrl(flow?.authorizationUrl, base),
            deviceAuthorizationUrl: externalUrl(flow?.deviceAuthorizationUrl, base),
            tokenUrl: externalUrl(flow?.tokenUrl, base),
            refreshUrl: externalUrl(flow?.refreshUrl, base),
            scopes: flow?.scopes,
          }),
        )
      : undefined,
  })
}

export function normalizeSchema(raw, ctx = { seen: new Map(), building: new Set() }) {
  if (raw === undefined || raw === null || raw === true) return { kind: 'any' }
  if (raw === false) return { kind: 'never' }

  const memo = ctx.seen.get(raw)
  if (memo) {
    // Still being built: a real cycle. Already built: the schema is only shared.
    if (ctx.building.has(raw)) memo.circular = true
    return memo
  }

  // Registered before the descent, so that a cycle finds this node instead of recursing.
  const node = {}
  ctx.seen.set(raw, node)
  ctx.building.add(raw)
  try {
    buildSchemaNode(node, raw, ctx)
  } finally {
    ctx.building.delete(raw)
  }
  return node
}

const TYPE_ALIASES = { bool: 'boolean', int: 'integer', float: 'number', double: 'number' }

function buildSchemaNode(node, raw, ctx) {
  // Before any descent: a definition must have its name by the time a node is built from it.
  if (raw.$defs && typeof raw.$defs === 'object') {
    if (!ctx.componentNames) ctx.componentNames = new Map()
    const names = ctx.componentNames
    for (const [name, schema] of Object.entries(raw.$defs)) {
      if (schema && typeof schema === 'object' && !names.has(schema)) names.set(schema, name)
    }
  }

  let types = Array.isArray(raw.type)
    ? [...raw.type]
    : typeof raw.type === 'string'
      ? [raw.type]
      : []
  types = types.map((t) => TYPE_ALIASES[t] ?? t)
  if (raw.nullable === true && !types.includes('null')) types.push('null')
  const mainTypes = types.filter((t) => t !== 'null')
  node.type = mainTypes[0] ?? inferType(raw)
  if (types.includes('null')) node.nullable = true
  if (mainTypes.length > 1) node.types = mainTypes

  const enumerated = enumOf(raw)
  if (enumerated?.union && !node.type) node.type = valueType(enumerated.values)
  for (const keyword of ['allOf', 'oneOf', 'anyOf']) {
    if (enumerated?.union) break
    if (Array.isArray(raw[keyword]) && raw[keyword].length) {
      node.composite = { keyword, variants: raw[keyword].map((s) => normalizeSchema(s, ctx)) }
      break
    }
  }

  const discriminator = buildDiscriminator(raw, node, ctx)
  if (discriminator) node.discriminator = discriminator

  node.schemaName = ctx.componentNames?.get(raw)
  node.title = raw.title
  node.description = raw.description
  node.format = raw.format
  node.default = raw.default
  node.deprecated = raw.deprecated === true || undefined
  node.readOnly = raw.readOnly === true || undefined
  node.writeOnly = raw.writeOnly === true || undefined
  node.externalDocs = normalizeExternalDocs(raw.externalDocs, ctx.linkBase)

  if (enumerated) node.enum = enumerated.values
  if (enumerated?.descriptions) node.enumDescriptions = enumerated.descriptions

  const examples = Array.isArray(raw.examples)
    ? raw.examples
    : raw.example !== undefined
      ? [raw.example]
      : []
  if (examples.length) node.examples = examples

  let { minimum, maximum } = raw
  let exclusiveMinimum = raw.exclusiveMinimum
  let exclusiveMaximum = raw.exclusiveMaximum
  if (typeof exclusiveMinimum === 'boolean') {
    exclusiveMinimum = exclusiveMinimum ? minimum : undefined
    if (exclusiveMinimum !== undefined) minimum = undefined
  }
  if (typeof exclusiveMaximum === 'boolean') {
    exclusiveMaximum = exclusiveMaximum ? maximum : undefined
    if (exclusiveMaximum !== undefined) maximum = undefined
  }
  node.minimum = minimum
  node.maximum = maximum
  node.exclusiveMinimum = exclusiveMinimum
  node.exclusiveMaximum = exclusiveMaximum

  node.multipleOf = raw.multipleOf
  node.minLength = raw.minLength
  node.maxLength = raw.maxLength
  node.pattern = raw.pattern
  node.minItems = raw.minItems
  node.maxItems = raw.maxItems
  node.uniqueItems = raw.uniqueItems === true || undefined
  node.minProperties = raw.minProperties
  node.maxProperties = raw.maxProperties

  const requiredNames = Array.isArray(raw.required) ? raw.required : []
  if (raw.properties) {
    const requiredSet = new Set(requiredNames)
    node.properties = Object.entries(raw.properties).map(([name, s]) => ({
      name,
      required: requiredSet.has(name),
      schema: normalizeSchema(s, ctx),
    }))
  }
  if (requiredNames.length) node.required = requiredNames
  if (raw.additionalProperties !== undefined) {
    node.additionalProperties =
      typeof raw.additionalProperties === 'object'
        ? normalizeSchema(raw.additionalProperties, ctx)
        : raw.additionalProperties
  }

  if (raw.items !== undefined) node.items = normalizeSchema(raw.items, ctx)
  if (Array.isArray(raw.prefixItems))
    node.tupleItems = raw.prefixItems.map((s) => normalizeSchema(s, ctx))

  const conditional = prune({
    if: raw.if !== undefined ? normalizeSchema(raw.if, ctx) : undefined,
    // biome-ignore lint/suspicious/noThenProperty: JSON Schema keyword.
    then: raw.then !== undefined ? normalizeSchema(raw.then, ctx) : undefined,
    else: raw.else !== undefined ? normalizeSchema(raw.else, ctx) : undefined,
  })
  if (Object.keys(conditional).length) node.conditional = conditional
  if (raw.not !== undefined) node.not = normalizeSchema(raw.not, ctx)

  if (raw.patternProperties && typeof raw.patternProperties === 'object') {
    const entries = Object.entries(raw.patternProperties).map(([pattern, s]) => ({
      pattern,
      schema: normalizeSchema(s, ctx),
    }))
    if (entries.length) node.patternProperties = entries
  }
  if (raw.propertyNames !== undefined) node.propertyNames = normalizeSchema(raw.propertyNames, ctx)
  if (raw.dependentRequired && typeof raw.dependentRequired === 'object') {
    const entries = Object.entries(raw.dependentRequired).filter(([, names]) =>
      Array.isArray(names),
    )
    if (entries.length) node.dependentRequired = Object.fromEntries(entries)
  }
  if (raw.dependentSchemas && typeof raw.dependentSchemas === 'object') {
    const entries = Object.entries(raw.dependentSchemas).map(([name, s]) => ({
      name,
      schema: normalizeSchema(s, ctx),
    }))
    if (entries.length) node.dependentSchemas = entries
  }
  for (const keyword of ['unevaluatedProperties', 'unevaluatedItems']) {
    if (raw[keyword] === undefined) continue
    node[keyword] =
      typeof raw[keyword] === 'object' ? normalizeSchema(raw[keyword], ctx) : raw[keyword]
  }
  if (raw.contains !== undefined) node.contains = normalizeSchema(raw.contains, ctx)
  node.minContains = raw.minContains
  node.maxContains = raw.maxContains
  node.contentEncoding = raw.contentEncoding
  node.contentMediaType = raw.contentMediaType
  node.xml = normalizeXml(raw.xml)

  node.kind = node.composite
    ? 'composite'
    : node.type === 'object'
      ? 'object'
      : node.type === 'array'
        ? 'array'
        : node.type
          ? 'primitive'
          : 'any'

  prune(node)
}

function buildDiscriminator(raw, node, ctx) {
  const propertyName = raw.discriminator?.propertyName
  if (typeof propertyName !== 'string' || !propertyName) return undefined

  const keyword = node.composite?.keyword
  const variants = keyword === 'oneOf' || keyword === 'anyOf' ? node.composite.variants : null
  const targets = variants
    ? variants.map((variant, variantIndex) => ({ schemaName: variant.schemaName, variantIndex }))
    : (ctx.allOfChildren?.get(raw) ?? []).map((schemaName) => ({ schemaName, variantIndex: null }))

  const declared = raw.discriminator.mapping
  const at = (target) => {
    const name = mappingTargetName(target)
    return name === null ? -1 : targets.findIndex((t) => t.schemaName === name)
  }

  const mapping = []
  const claimed = new Set()
  for (const [key, target] of Object.entries(
    declared && typeof declared === 'object' ? declared : {},
  )) {
    const index = at(target)
    if (index >= 0) claimed.add(index)
    mapping.push(
      prune({
        key,
        schemaName: mappingTargetName(target) ?? undefined,
        variantIndex: index >= 0 ? targets[index].variantIndex : null,
      }),
    )
  }
  targets.forEach((target, index) => {
    if (claimed.has(index) || target.schemaName === undefined) return
    mapping.push({
      key: target.schemaName,
      schemaName: target.schemaName,
      variantIndex: target.variantIndex,
    })
  })
  if (!mapping.length) return undefined

  const fallback = at(raw.discriminator.defaultMapping)
  if (fallback >= 0) {
    const name = targets[fallback].schemaName
    for (const entry of mapping) if (entry.schemaName === name) entry.default = true
  }
  return prune({
    propertyName,
    mapping,
    defaultIndex: fallback >= 0 ? (targets[fallback].variantIndex ?? undefined) : undefined,
  })
}

function normalizeXml(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const nodeType =
    textOrUndefined(raw.nodeType) ??
    (raw.attribute === true ? 'attribute' : raw.wrapped === true ? 'element' : undefined)
  return orUndefined({
    name: textOrUndefined(raw.name),
    namespace: textOrUndefined(raw.namespace),
    prefix: textOrUndefined(raw.prefix),
    nodeType,
  })
}

function mappingTargetName(target) {
  if (typeof target !== 'string' || !target) return null
  return unescapePointerToken(target.split('/').pop())
}

export function defaultVariant(node) {
  const discriminator = node?.discriminator
  if (!discriminator) return null
  const byDefault =
    discriminator.defaultIndex === undefined
      ? undefined
      : discriminator.mapping.find((entry) => entry.variantIndex === discriminator.defaultIndex)
  const entry = byDefault ?? discriminator.mapping.find((entry) => entry.variantIndex !== null)
  return entry ? { index: entry.variantIndex, key: entry.key } : null
}

export function enumOf(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const union = constantUnion(raw)
  const values = union
    ? union.values
    : Array.isArray(raw.enum)
      ? raw.enum
      : raw.const !== undefined
        ? [raw.const]
        : null
  if (!values) return null
  const descriptions = union ? union.descriptions : extensionEnumDescriptions(raw, values)
  return { values, descriptions, union: Boolean(union) }
}

const CONSTANT_BRANCH_KEYS = new Set([
  'const',
  'enum',
  'title',
  'description',
  'type',
  'deprecated',
  '$comment',
])

function constantUnion(raw) {
  if (Array.isArray(raw.enum) || raw.const !== undefined) return null
  const branches = Array.isArray(raw.oneOf) ? raw.oneOf : raw.anyOf
  if (!Array.isArray(branches) || !branches.length || raw.allOf) return null
  const values = []
  const descriptions = []
  const seen = new Set()
  for (const branch of branches) {
    if (!branch || typeof branch !== 'object' || Array.isArray(branch)) return null
    if (Object.keys(branch).some((key) => !CONSTANT_BRANCH_KEYS.has(key) && !key.startsWith('x-')))
      return null
    const value =
      branch.const !== undefined
        ? branch.const
        : Array.isArray(branch.enum) && branch.enum.length === 1
          ? branch.enum[0]
          : undefined
    if (value === undefined) return null
    const key = JSON.stringify(value)
    if (seen.has(key)) return null
    seen.add(key)
    values.push(value)
    descriptions.push(textOrUndefined(branch.description) ?? textOrUndefined(branch.title) ?? null)
  }
  return { values, descriptions: descriptions.some(Boolean) ? descriptions : undefined }
}

function valueType(values) {
  const sample = values.find((value) => value !== null)
  if (sample === undefined) return undefined
  return Array.isArray(sample) ? 'array' : typeof sample
}

function extensionEnumDescriptions(raw, values) {
  if (!values.length) return undefined
  const source = raw['x-enum-descriptions'] ?? raw['x-enumDescriptions']
  if (!source || typeof source !== 'object') return undefined
  const descriptions = values.map(
    (value, index) =>
      textOrUndefined(Array.isArray(source) ? source[index] : source[String(value)]) ?? null,
  )
  return descriptions.some(Boolean) ? descriptions : undefined
}

export function inferType(raw) {
  if (
    raw.properties ||
    raw.additionalProperties !== undefined ||
    raw.required ||
    raw.minProperties !== undefined ||
    raw.patternProperties ||
    raw.propertyNames !== undefined ||
    raw.dependentRequired ||
    raw.dependentSchemas
  ) {
    return 'object'
  }
  if (raw.items !== undefined || raw.prefixItems || raw.contains !== undefined) return 'array'
  const values = Array.isArray(raw.enum) ? raw.enum : raw.const !== undefined ? [raw.const] : []
  const sample = values.find((v) => v !== null)
  if (sample !== undefined) return Array.isArray(sample) ? 'array' : typeof sample
  return undefined
}

// In place: cyclic nodes rely on the identity of the object.
function prune(obj) {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key]
  return obj
}

export function toSerializable(value, maxDepth = 60, ancestors = new Set()) {
  if (!value || typeof value !== 'object') return value
  if (ancestors.has(value)) return '↻ (circular)'
  if (maxDepth <= 0) return '… (max depth)'
  ancestors.add(value)
  const out = Array.isArray(value)
    ? value.map((v) => toSerializable(v, maxDepth - 1, ancestors))
    : Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, toSerializable(v, maxDepth - 1, ancestors)]),
      )
  ancestors.delete(value)
  return out
}
