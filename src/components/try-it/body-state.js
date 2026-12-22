import { mergeAllOf } from '../../openapi/all-of.js'
import { bodyKind, isFieldsKind, isFileSchema } from '../../openapi/body-kind.js'
import { coerceDeep } from '../../openapi/coerce.js'
import { sampleValue } from '../../openapi/sample.js'
import { paramPrefill } from '../../openapi/prefill.js'
import { displayableExample, isSerializedExample } from '../../openapi/examples.js'
import { isXmlMedia, xmlSample } from '../../openapi/sample-xml.js'
import { readHeaderMemory } from '../../storage/header-memory.js'

export function buildHeaderRows(env, op) {
  const memory = readHeaderMemory()
  const rows = []
  const seen = new Set()
  const push = (name, value) => {
    rows.push({ name, value })
    seen.add(name.toLowerCase())
  }
  for (const h of env?.defaultHeaders ?? []) {
    if (h.name) push(h.name, memory[h.name.toLowerCase()]?.value ?? h.value)
  }
  for (const p of op.parameters.filter((p) => p.in === 'header')) {
    if (!seen.has(p.name.toLowerCase()))
      push(p.name, memory[p.name.toLowerCase()]?.value ?? paramPrefill(p) ?? '')
  }
  for (const [key, m] of Object.entries(memory)) {
    if (!seen.has(key)) push(m.name, m.value)
  }
  return rows
}

function formFieldsFrom(content, kind) {
  const schema = mergeAllOf(content?.schema) ?? content?.schema
  if (schema?.kind !== 'object') return []
  return (schema.properties ?? [])
    .filter((p) => !p.schema?.readOnly)
    .map((p) => ({
      name: p.name,
      schema: p.schema,
      required: p.required,
      binary: kind === 'multipart' && isFileSchema(p.schema),
      value: '',
      file: null,
    }))
}

export function bodyStateFor(content) {
  const kind = bodyKind(content)
  return {
    bodyKind: kind,
    formFields: isFieldsKind(kind) ? formFieldsFrom(content, kind) : null,
    bodyFile: null,
    bodySource: kind === 'binary' ? 'file' : 'text',
    body: isFieldsKind(kind) ? '' : prefillBody(content),
  }
}

export function acceptAttribute(mediaType) {
  const essence = String(mediaType ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (!essence || essence === 'application/octet-stream' || essence.endsWith('/*')) return ''
  return essence
}

export function prefillBody(content) {
  if (!content) return ''
  const example = displayableExample(content.examples)
  if (example) {
    return isSerializedExample(example)
      ? String(example.value)
      : JSON.stringify(coerceDeep(example.value, content.schema), null, 2)
  }
  if (isXmlMedia(content.mediaType)) return xmlSample(content.schema)
  if (!/json/i.test(content.mediaType ?? '')) return ''
  const skeleton = sampleValue(content.schema)
  return skeleton === null ? '' : JSON.stringify(skeleton, null, 2)
}
