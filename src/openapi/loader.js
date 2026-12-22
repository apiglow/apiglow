import $RefParser from '@apidevtools/json-schema-ref-parser'
import { dereferenceInternal } from './deref.js'
import { normalizeDocument } from './model.js'
import { childPosition, isPayloadPointer, PAYLOAD, ROOT } from './payload.js'
import { applyOverlays } from './overlay.js'
import { convertSwagger2, isSwagger2 } from './swagger2.js'
import { readUserOverlay, seedUserOverlay, USER_OVERLAY_TOO_LARGE } from './user-overlay.js'
import { isSupportedOpenapi, NEWEST_OPENAPI } from './versions.js'

export class SchemaLoadError extends Error {
  constructor(code, detail = {}) {
    super(`schema load failed: ${code}`)
    this.name = 'SchemaLoadError'
    this.code = code
    this.detail = detail
  }
}

// ref-parser's own HTTP resolver needs Node's `Buffer`, absent from browsers.
const fetchHttpResolver = {
  order: 100,
  canRead: /^https?:\/\//i,
  async read(file) {
    const response = await fetch(file.url)
    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}: ${file.url}`)
      err.status = response.status
      throw err
    }
    return response.text()
  },
}

// ref-parser's parsers call `Buffer.isBuffer` even in the browser.
function stubBuffer() {
  globalThis.Buffer ??= { isBuffer: () => false }
}

// A macrotask, not a microtask: it lets the browser paint between two heavy stages.
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

function loaded(sourceOf, document, options, overlays = null, problems = []) {
  let model
  try {
    model = buildModel(document, options)
  } catch (err) {
    if (problems.length) throw new SchemaLoadError('malformed', { cause: err, problems })
    throw err
  }
  const result = { model, document, overlays, problems }
  Object.defineProperty(result, 'source', { get: sourceOf, enumerable: true })
  return result
}

async function overlaid(doc, options, resolve) {
  const warnings = []
  await seedFromHost(options.userOverlay, resolve, warnings)
  const user = readUserOverlay()
  const hosted = options.overlays ?? []
  if (!hosted.length && !user && !warnings.length)
    return { document: doc, diagnostics: null, documents: [] }
  const documents = []
  for (const entry of hosted) {
    const document = await overlayDocument(entry, resolve, warnings)
    if (document) documents.push(document)
  }
  if (user) documents.push(user)
  const applied = applyOverlays(doc, documents)
  return {
    document: applied.document,
    // Kept so that the lazy `source` rebuild applies the same overlays: storage may have changed
    // since.
    documents,
    diagnostics: {
      count: hosted.length + (user ? 1 : 0),
      actions: applied.actions,
      warnings: [...warnings, ...applied.warnings],
      infos: applied.infos,
      // The user's overlay is always the last one: this is its 1-based position.
      user: user ? documents.length : null,
    },
  }
}

async function overlayDocument(entry, resolve, warnings) {
  if (entry && typeof entry === 'object') return entry
  if (typeof entry !== 'string' || !entry.trim()) {
    warnings.push({ code: 'overlay-invalid' })
    return null
  }
  try {
    return await $RefParser.parse(entry, { resolve })
  } catch (err) {
    console.error('[api-doc] overlay fetch failed:', entry, err)
    warnings.push({ code: 'overlay-fetch-failed', url: entry })
    return null
  }
}

async function seedFromHost(declared, resolve, warnings) {
  if (declared == null) return
  const document = await overlayDocument(declared, resolve, warnings)
  if (!document) return
  const result = seedUserOverlay(document)
  if (result.ok) return
  warnings.push({
    code:
      result.code === USER_OVERLAY_TOO_LARGE
        ? 'user-overlay-seed-too-large'
        : 'user-overlay-seed-invalid',
  })
}

// Must run before dereferencing: the converter also rewrites the `$ref` pointers.
function upconverted(doc) {
  return isSwagger2(doc) ? convertSwagger2(doc) : doc
}

function documentBase(doc, url) {
  const self = typeof doc?.$self === 'string' ? doc.$self.trim() : ''
  if (!self) return null
  try {
    // `url` may be relative to the page, and a relative base makes `new URL` throw even for an
    // absolute `$self`.
    const page = globalThis.location?.href ?? 'https://schema.invalid/'
    return new URL(self, url ? new URL(url, page) : page).href
  } catch {
    return null
  }
}

const FILE_URL = /^file:/i

// Duplicated from `read-document.js`: importing it would pull its YAML parser into app.js.
const LOOKS_LIKE_JSON = /^\s*[[{]/

const isMapping = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

async function readTolerantly(text) {
  const { readDocument } = await import(
    /* @vite-ignore */ new URL(/* @vite-ignore */ './read-document.js', import.meta.url).href
  )
  return readDocument(text)
}

// Text that looks like JSON never goes to ref-parser, which would read it as YAML and silently
// accept a trailing comma.
async function readRoot(text, parseYaml) {
  let root = null
  if (text !== null) {
    try {
      root = JSON.parse(text)
    } catch {
      root = null
    }
  }
  if (isMapping(root)) return { root, problems: [], json: true }
  let failed = text !== null && root === null && LOOKS_LIKE_JSON.test(text)
  if (!failed && !Array.isArray(root)) {
    try {
      root = await parseYaml()
    } catch (err) {
      if (text === null) throw err
      failed = true
    }
  }
  let problems = []
  if (failed) ({ document: root, problems } = await readTolerantly(text))
  if (isMapping(root)) return { root, problems, json: false }
  throw new SchemaLoadError(problems.length ? 'malformed' : 'invalid-schema', {
    problems,
    content: root,
  })
}

export async function loadApiModel(url, options = {}) {
  let text = null
  if (FILE_URL.test(String(url))) {
    if (options.body !== undefined) text = await options.body
  } else {
    let response
    try {
      response = await (options.response ?? fetch(url))
    } catch (err) {
      throw new SchemaLoadError('network', { cause: err })
    }
    if (!response.ok) throw new SchemaLoadError('http', { status: response.status })
    try {
      text = (await options.body) ?? (await response.text())
    } catch (err) {
      throw new SchemaLoadError('network', { cause: err })
    }
  }

  stubBuffer()

  const resolve = { http: fetchHttpResolver }
  let sourceOf
  let dereferenced
  let baseUri = null
  let overlays = null
  let problems = []
  try {
    const read = await readRoot(text, () => $RefParser.parse(url, { resolve }))
    const { root, json: isJson } = read
    problems = read.problems
    const parsed = await overlaid(root, options, resolve)
    overlays = parsed.diagnostics
    const source = upconverted(parsed.document)
    baseUri = documentBase(source, url)
    if (isJson) {
      // `source` is dereferenced in place below: the copy that keeps its `$ref`s is rebuilt from
      // the text, on demand.
      const rebuild = () =>
        upconverted(
          parsed.documents.length
            ? applyOverlays(JSON.parse(text), parsed.documents).document
            : JSON.parse(text),
        )
      let memo = null
      sourceOf = () => {
        memo ??= rebuild()
        return memo
      }
      await nextTask()
      try {
        dereferenced = dereferenceInternal(source)
      } catch {
        // `rebuild()`, not `source`: the aborted pass left it half-substituted.
        dereferenced = await crawl(baseUri ?? url, rebuild(), rebuild, resolve)
      }
    } else {
      sourceOf = () => source
      await nextTask()
      const clone = structuredClone(source)
      try {
        dereferenced = dereferenceInternal(clone)
      } catch {
        dereferenced = await crawl(baseUri ?? url, structuredClone(source), () => source, resolve)
      }
    }
  } catch (err) {
    if (err instanceof SchemaLoadError) throw err
    throw new SchemaLoadError('malformed', { cause: err, problems })
  }
  await nextTask()
  const result = loaded(
    sourceOf,
    dereferenced,
    { ...options, baseUri, documentUrl: url },
    overlays,
    problems,
  )
  await nextTask()
  return result
}

export async function loadInlineApiModel(source, options = {}) {
  let doc
  let problems = []
  if (typeof source === 'string') {
    ;({ root: doc, problems } = await readRoot(source, () => parseInlineYaml(source)))
  } else if (source && typeof source === 'object') {
    // Dereferencing mutates its input: the host page's object must stay intact.
    doc = structuredClone(source)
  } else {
    throw new SchemaLoadError('invalid-schema')
  }
  stubBuffer()
  const resolve = { http: fetchHttpResolver }
  const overlaidDoc = await overlaid(doc, options, resolve)
  doc = upconverted(overlaidDoc.document)
  let dereferenced
  const baseUri = documentBase(doc, globalThis.location?.href ?? null)
  try {
    const clone = structuredClone(doc)
    await nextTask()
    try {
      dereferenced = dereferenceInternal(clone)
    } catch {
      dereferenced = await crawl(baseUri, structuredClone(doc), () => doc, resolve)
    }
  } catch (err) {
    throw new SchemaLoadError('malformed', { cause: err, problems })
  }
  await nextTask()
  const result = loaded(
    () => doc,
    dereferenced,
    { ...options, baseUri },
    overlaidDoc.diagnostics,
    problems,
  )
  await nextTask()
  return result
}

async function crawl(base, document, original, resolve) {
  const options = {
    resolve,
    continueOnError: true,
    dereference: { excludedPathMatcher: isPayloadPointer },
  }
  try {
    return base
      ? await $RefParser.dereference(base, document, options)
      : await $RefParser.dereference(document, options)
  } catch (err) {
    const partial = err?.files?.schema
    const errors = err?.errors
    if (!partial || !Array.isArray(errors) || !errors.every((e) => Array.isArray(e.path))) {
      throw err
    }
    restoreRefs(partial, original())
    return partial
  }
}

// ref-parser leaves `null` where a `$ref` fails, and its error list omits the uses chained
// through it.
function restoreRefs(partial, before) {
  const walk = (now, was, position) => {
    for (const key of Array.isArray(was) ? was.keys() : Object.keys(was)) {
      const written = was[key]
      const next = childPosition(position, key, written)
      if (next === PAYLOAD || !written || typeof written !== 'object') continue
      if (now[key] == null && typeof written.$ref === 'string') now[key] = structuredClone(written)
      else if (now[key] && typeof now[key] === 'object') walk(now[key], written, next)
    }
  }
  if (partial && before && typeof before === 'object') walk(partial, before, ROOT)
}

export async function parseDocumentText(text) {
  try {
    return JSON.parse(text)
  } catch {
    try {
      return await parseInlineYaml(text)
    } catch (err) {
      throw new SchemaLoadError('malformed', { cause: err })
    }
  }
}

// Only the extension matters: it makes ref-parser pick its YAML parser.
const INLINE_YAML_URL = 'inline:/spec.yaml'

function parseInlineYaml(text) {
  stubBuffer()
  return $RefParser.parse(INLINE_YAML_URL, {
    resolve: {
      inline: { order: 1, canRead: /^inline:/, read: () => text },
      file: false,
    },
  })
}

export function buildModel(doc, options = {}) {
  const converted = upconverted(doc)
  const version = typeof converted?.openapi === 'string' ? converted.openapi : null
  if (options.anyVersion && isMapping(converted) && !isSupportedOpenapi(version)) {
    return normalized({ ...converted, openapi: NEWEST_OPENAPI }, options)
  }
  if (!version) {
    if (typeof doc?.swagger === 'string')
      throw new SchemaLoadError('unsupported-version', { found: doc.swagger })
    throw new SchemaLoadError('invalid-schema')
  }
  if (!isSupportedOpenapi(version))
    throw new SchemaLoadError('unsupported-version', { found: version })
  return normalized(converted, options)
}

function normalized(doc, options) {
  try {
    return normalizeDocument(doc, options)
  } catch (err) {
    throw new SchemaLoadError('invalid-schema', { cause: err })
  }
}
