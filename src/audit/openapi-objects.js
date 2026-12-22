import { escapePointerToken } from '../scenarios/pointer.js'
import { nodeAt } from './ref-pointer.js'
import { subschemas } from './schema-keywords.js'

const string = { kind: 'string' }
const boolean = { kind: 'boolean' }
const any = { kind: 'any' }
const url = { kind: 'string', url: true }
const obj = (kind, extra = {}) => ({ kind, ...extra })
const array = (kind, { ref, ...extra } = {}) => ({ kind: { array: kind, ref }, ...extra })
const map = (kind, { ref, ...extra } = {}) => ({ kind: { map: kind, ref }, ...extra })

const PARAMETER_STYLES = [
  'matrix',
  'label',
  'simple',
  'form',
  'spaceDelimited',
  'pipeDelimited',
  'deepObject',
  { value: 'cookie', since: 2 },
]

export const OBJECTS = {
  OpenAPI: {
    openapi: { ...string, required: true },
    $self: { ...url, since: 2 },
    info: obj('Info', { required: true }),
    jsonSchemaDialect: { ...url, since: 1 },
    servers: array('Server'),
    paths: obj('Paths', { required: 1 }),
    webhooks: map('PathItem', { since: 1, ref: true }),
    components: obj('Components'),
    security: array('SecurityRequirement'),
    tags: array('Tag'),
    externalDocs: obj('ExternalDocumentation'),
  },
  Info: {
    title: { ...string, required: true },
    summary: { ...string, since: 1 },
    description: string,
    termsOfService: url,
    contact: obj('Contact'),
    license: obj('License'),
    version: { ...string, required: true },
  },
  Contact: { name: string, url, email: string },
  License: {
    name: { ...string, required: true },
    identifier: { ...string, since: 1 },
    url,
  },
  Server: {
    url: { ...string, required: true },
    description: string,
    name: { ...string, since: 2 },
    variables: map('ServerVariable'),
  },
  ServerVariable: {
    enum: { kind: { array: 'string' } },
    default: { ...string, required: true },
    description: string,
  },
  Components: {
    schemas: map('Schema'),
    responses: map('Response', { ref: true }),
    parameters: map('Parameter', { ref: true }),
    examples: map('Example', { ref: true }),
    requestBodies: map('RequestBody', { ref: true }),
    headers: map('Header', { ref: true }),
    securitySchemes: map('SecurityScheme', { ref: true }),
    links: map('Link', { ref: true }),
    callbacks: map('Callback', { ref: true }),
    pathItems: map('PathItem', { since: 1, ref: true }),
    mediaTypes: map('MediaType', { since: 2, ref: true }),
  },
  Paths: {},
  PathItem: {
    $ref: string,
    summary: string,
    description: string,
    get: obj('Operation'),
    put: obj('Operation'),
    post: obj('Operation'),
    delete: obj('Operation'),
    options: obj('Operation'),
    head: obj('Operation'),
    patch: obj('Operation'),
    trace: obj('Operation'),
    query: obj('Operation', { since: 2 }),
    additionalOperations: map('Operation', { since: 2 }),
    servers: array('Server'),
    parameters: array('Parameter', { ref: true }),
  },
  Operation: {
    tags: { kind: { array: 'string' } },
    summary: string,
    description: string,
    externalDocs: obj('ExternalDocumentation'),
    operationId: string,
    parameters: array('Parameter', { ref: true }),
    requestBody: obj('RequestBody', { ref: true }),
    responses: obj('Responses', { required: 1 }),
    callbacks: map('Callback', { ref: true }),
    deprecated: boolean,
    security: array('SecurityRequirement'),
    servers: array('Server'),
  },
  ExternalDocumentation: { description: string, url: { ...url, required: true } },
  Parameter: {
    name: { ...string, required: true },
    in: {
      ...string,
      required: true,
      values: ['query', 'header', 'path', 'cookie', { value: 'querystring', since: 2 }],
    },
    description: string,
    required: boolean,
    deprecated: boolean,
    allowEmptyValue: boolean,
    style: { ...string, values: PARAMETER_STYLES },
    explode: boolean,
    allowReserved: boolean,
    schema: obj('Schema'),
    example: any,
    examples: map('Example', { ref: true }),
    content: map('MediaType', { ref: 2 }),
  },
  RequestBody: {
    description: string,
    content: map('MediaType', { required: true, ref: 2 }),
    required: boolean,
  },
  MediaType: {
    schema: obj('Schema'),
    itemSchema: obj('Schema', { since: 2 }),
    example: any,
    examples: map('Example', { ref: true }),
    encoding: map('Encoding'),
    prefixEncoding: array('Encoding', { since: 2 }),
    itemEncoding: obj('Encoding', { since: 2 }),
  },
  Encoding: {
    contentType: string,
    headers: map('Header', { ref: true }),
    style: { ...string, values: ['form', 'spaceDelimited', 'pipeDelimited', 'deepObject'] },
    explode: boolean,
    allowReserved: boolean,
    encoding: map('Encoding', { since: 2 }),
    prefixEncoding: array('Encoding', { since: 2 }),
    itemEncoding: obj('Encoding', { since: 2 }),
  },
  Responses: {},
  Response: {
    summary: { ...string, since: 2 },
    description: { ...string, required: 2 },
    headers: map('Header', { ref: true }),
    content: map('MediaType', { ref: 2 }),
    links: map('Link', { ref: true }),
  },
  Callback: {},
  Example: {
    summary: string,
    description: string,
    value: any,
    dataValue: { ...any, since: 2 },
    serializedValue: { ...string, since: 2 },
    externalValue: url,
  },
  Link: {
    operationRef: string,
    operationId: string,
    parameters: { kind: { map: 'any' } },
    requestBody: any,
    description: string,
    server: obj('Server'),
  },
  Header: {
    description: string,
    required: boolean,
    deprecated: boolean,
    allowEmptyValue: { ...boolean, removed: 2 },
    style: { ...string, values: ['simple'] },
    explode: boolean,
    allowReserved: { ...boolean, removed: 2 },
    schema: obj('Schema'),
    example: any,
    examples: map('Example', { ref: true }),
    content: map('MediaType', { ref: 2 }),
  },
  Tag: {
    name: { ...string, required: true },
    summary: { ...string, since: 2 },
    description: string,
    externalDocs: obj('ExternalDocumentation'),
    parent: { ...string, since: 2 },
    kind: { ...string, since: 2 },
  },
  Reference: {
    $ref: { ...string, required: true },
    summary: { ...string, since: 1 },
    description: { ...string, since: 1 },
  },
  Discriminator: {
    propertyName: { ...string, required: true },
    mapping: { kind: { map: 'string' } },
    defaultMapping: { ...string, since: 2 },
  },
  XML: {
    name: string,
    namespace: url,
    prefix: string,
    attribute: boolean,
    wrapped: boolean,
    nodeType: {
      ...string,
      since: 2,
      values: ['element', 'attribute', 'text', 'cdata', 'none'],
    },
  },
  SecurityScheme: {
    type: {
      ...string,
      required: true,
      values: ['apiKey', 'http', 'oauth2', 'openIdConnect', { value: 'mutualTLS', since: 1 }],
    },
    description: string,
    name: string,
    in: { ...string, values: ['query', 'header', 'cookie'] },
    scheme: string,
    bearerFormat: string,
    flows: obj('OAuthFlows'),
    openIdConnectUrl: url,
    oauth2MetadataUrl: { ...url, since: 2 },
    deprecated: { ...boolean, since: 2 },
  },
  OAuthFlows: {
    implicit: obj('OAuthFlow'),
    password: obj('OAuthFlow'),
    clientCredentials: obj('OAuthFlow'),
    authorizationCode: obj('OAuthFlow'),
    deviceAuthorization: obj('OAuthFlow', { since: 2 }),
  },
  OAuthFlow: {
    authorizationUrl: url,
    deviceAuthorizationUrl: { ...url, since: 2 },
    tokenUrl: url,
    refreshUrl: url,
    scopes: { kind: { map: 'string' }, required: true },
  },
  SecurityRequirement: {},
}

export const PATTERNED = new Set(['Paths', 'Responses', 'Callback', 'SecurityRequirement'])

export function inVersion({ since = 0, removed = Number.POSITIVE_INFINITY }, minor) {
  return minor >= since && minor < removed
}

export function isRequired(field, minor) {
  if (field.required === true) return true
  return typeof field.required === 'number' && minor < field.required
}

export function allowedValues(field, minor) {
  return field.values
    ?.filter((entry) => typeof entry === 'string' || inVersion(entry, minor))
    .map((entry) => (typeof entry === 'string' ? entry : entry.value))
}

const SCHEMA_OBJECTS = {
  discriminator: 'Discriminator',
  xml: 'XML',
  externalDocs: 'ExternalDocumentation',
}

const MAX_DEPTH = 96

export function walkObjects(source, document, minor) {
  const entries = []
  const seen = new Set()

  const visit = (node, kind, dataPath, depth, external) => {
    if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return
    if (typeof kind === 'object') {
      const members = kind.array ? (Array.isArray(node) ? node.entries() : []) : null
      const entriesOf = members ?? (Array.isArray(node) ? [] : Object.entries(node))
      for (const [key, member] of entriesOf) {
        if (!kind.array && String(key).startsWith('x-')) continue
        typed(
          member,
          kind.array ?? kind.map,
          kind.ref,
          `${dataPath}/${escapePointerToken(key)}`,
          depth + 1,
          external,
        )
      }
      return
    }
    if (Array.isArray(node) || seen.has(node)) return
    seen.add(node)
    entries.push({ type: kind, node, dataPath })
    if (kind === 'Schema') return visitSchema(node, dataPath, depth, external)
    if (PATTERNED.has(kind)) return visitPatterned(node, kind, dataPath, depth, external)
    for (const [key, field] of Object.entries(OBJECTS[kind] ?? {})) {
      if (
        node[key] === undefined ||
        (typeof field.kind === 'string' && !OBJECTS[field.kind] && field.kind !== 'Schema')
      )
        continue
      typed(
        node[key],
        field.kind,
        field.ref,
        `${dataPath}/${escapePointerToken(key)}`,
        depth + 1,
        external,
      )
    }
  }

  const followed = (ref, dataPath, external) => {
    if (external || ref.startsWith('#')) return null
    const target = nodeAt(document, dataPath)
    return target && typeof target === 'object' && typeof target.$ref !== 'string' ? target : null
  }

  const typed = (value, kind, ref, dataPath, depth, external) => {
    if (typeof kind === 'string' && !OBJECTS[kind] && kind !== 'Schema') return
    const isRef = value && typeof value === 'object' && typeof value.$ref === 'string'
    if (isRef && kind === 'PathItem') {
      const target = followed(value.$ref, dataPath, external)
      return visit(target ?? value, kind, dataPath, depth, external || target !== null)
    }
    if (isRef && (ref === true || typeof ref === 'number' || kind === 'Schema')) {
      if (seen.has(value)) return
      seen.add(value)
      const since = typeof ref === 'number' ? { since: ref } : {}
      entries.push({ type: 'Reference', expected: kind, node: value, dataPath, ...since })
      const target = followed(value.$ref, dataPath, external)
      if (target) visit(target, kind, dataPath, depth, true)
      // From 3.1 the siblings of a Schema's `$ref` apply: the node is a Schema too. A followed
      // target already carries them.
      else if (kind === 'Schema' && minor >= 1 && Object.keys(value).length > 1) {
        entries.push({ type: 'Schema', node: value, dataPath })
        visitSchema(value, dataPath, depth, external)
      }
      return
    }
    visit(value, kind, dataPath, depth, external)
  }

  const visitSchema = (schema, dataPath, depth, external) => {
    const child = (value, ...segments) =>
      typed(
        value,
        'Schema',
        true,
        `${dataPath}/${segments.map(escapePointerToken).join('/')}`,
        depth + 1,
        external,
      )
    for (const [sub, ...segments] of subschemas(schema)) child(sub, ...segments)
    for (const [keyword, type] of Object.entries(SCHEMA_OBJECTS)) {
      if (schema[keyword] !== undefined) {
        typed(schema[keyword], type, undefined, `${dataPath}/${keyword}`, depth + 1, external)
      }
    }
  }

  const visitPatterned = (node, kind, dataPath, depth, external) => {
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith('x-')) continue
      const at = `${dataPath}/${escapePointerToken(key)}`
      if (kind === 'Paths' || kind === 'Callback')
        typed(value, 'PathItem', undefined, at, depth + 1, external)
      else if (kind === 'Responses') typed(value, 'Response', true, at, depth + 1, external)
    }
  }

  visit(source, 'OpenAPI', '', 0, false)
  return entries
}

const LABELS = {
  OpenAPI: 'OpenAPI',
  PathItem: 'Path Item',
  ExternalDocumentation: 'External Documentation',
  RequestBody: 'Request Body',
  MediaType: 'Media Type',
  ServerVariable: 'Server Variable',
  SecurityScheme: 'Security Scheme',
  SecurityRequirement: 'Security Requirement',
  OAuthFlows: 'OAuth Flows',
  OAuthFlow: 'OAuth Flow',
}

export function objectLabel(type) {
  return LABELS[type] ?? type
}

const SPELLINGS = {
  OpenAPI: '',
  XML: 'xml',
  ExternalDocumentation: 'externalDocs',
  OAuthFlows: 'flows',
  OAuthFlow: 'flow',
}

export function fieldSpelling(type, key) {
  const owner = SPELLINGS[type] ?? `${type[0].toLowerCase()}${type.slice(1)}`
  return owner ? `${owner}.${key}` : key
}
