// Bump when the fingerprint computation changes: stored snapshots would otherwise report every
// operation as changed.
export const FINGERPRINT_FORMAT = 4

// cyrb53. A collision only costs a missed changelog entry.
function hash53(str) {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

const MAX_DEPTH = 24

// A fingerprint must depend only on the subtree and the remaining budget, never on the path
// taken: the memo relies on it.
function createFingerprinter() {
  const memos = Array.from({ length: MAX_DEPTH + 1 }, () => new WeakMap())
  const walk = (value, budget) => {
    if (!value || typeof value !== 'object') return JSON.stringify(value) ?? '~'
    if (budget === 0) return '⋯'
    const memo = memos[budget]
    const cached = memo.get(value)
    if (cached !== undefined) return cached
    const parts = []
    if (Array.isArray(value)) {
      parts.push('[')
      for (const item of value) parts.push(walk(item, budget - 1))
      parts.push(']')
    } else {
      parts.push('{')
      for (const [key, v] of Object.entries(value)) {
        if (v === undefined) continue
        parts.push(`${key}:`, walk(v, budget - 1))
      }
      parts.push('}')
    }
    const text = hash53(parts.join('|'))
    memo.set(value, text)
    return text
  }
  return (value) => walk(value, MAX_DEPTH)
}

export const paramFieldKey = (param) => `param:${param.in}:${param.name}`
export const bodyPropKey = (mediaType, name) => `body:${mediaType}:${name}`
export const responseFieldKey = (status) => `response:${status}`
export const responsePropKey = (status, mediaType, name) =>
  `response:${status}:${mediaType}:${name}`

function topLevelProperties(schema) {
  const root = schema?.kind === 'array' ? schema.items : schema
  return root?.properties ?? []
}

function fieldFingerprints(op, fingerprint) {
  const fields = {}
  for (const param of op.parameters ?? []) fields[paramFieldKey(param)] = fingerprint(param)
  for (const content of op.requestBody?.contents ?? []) {
    for (const prop of topLevelProperties(content.itemSchema ?? content.schema)) {
      fields[bodyPropKey(content.mediaType, prop.name)] = fingerprint(prop)
    }
  }
  for (const response of op.responses ?? []) {
    fields[responseFieldKey(response.status)] = fingerprint(response)
    for (const content of response.contents ?? []) {
      for (const prop of topLevelProperties(content.itemSchema ?? content.schema)) {
        fields[responsePropKey(response.status, content.mediaType, prop.name)] = fingerprint(prop)
      }
    }
  }
  return fields
}

export function* fingerprintRun(model, batchSize = 100) {
  const fingerprint = createFingerprinter()
  const ops = [...model.operations, ...(model.webhooks ?? [])]
  const list = []
  for (const op of ops) {
    list.push({
      id: op.id,
      method: op.method,
      path: op.path,
      summary: op.summary ?? '',
      fingerprint: fingerprint(op),
      fields: fieldFingerprints(op, fingerprint),
    })
    if (list.length % batchSize === 0) yield
  }
  return list
}

export function operationFingerprints(model) {
  const run = fingerprintRun(model)
  let step = run.next()
  while (!step.done) step = run.next()
  return step.value
}

export function diffOperations(oldList, newList) {
  const oldById = new Map((oldList ?? []).map((op) => [op.id, op]))
  const newById = new Map((newList ?? []).map((op) => [op.id, op]))
  const strip = ({ id, method, path, summary }) => ({ id, method, path, summary })
  const added = [...newById.values()].filter((op) => !oldById.has(op.id)).map(strip)
  const removed = [...oldById.values()].filter((op) => !newById.has(op.id)).map(strip)
  const changed = [...newById.values()]
    .filter((op) => oldById.has(op.id) && oldById.get(op.id).fingerprint !== op.fingerprint)
    .map(strip)
  const byOp = {}
  for (const op of added) byOp[op.id] = { status: 'added', fields: {} }
  for (const op of changed) {
    byOp[op.id] = {
      status: 'changed',
      fields: diffFields(oldById.get(op.id).fields, newById.get(op.id).fields),
    }
  }
  return {
    added,
    removed,
    changed,
    byOp,
    empty: !added.length && !removed.length && !changed.length,
  }
}

function diffFields(oldFields, newFields) {
  const result = {}
  for (const [key, fingerprint] of Object.entries(newFields ?? {})) {
    const before = oldFields?.[key]
    if (before === undefined) result[key] = 'added'
    else if (before !== fingerprint) result[key] = 'changed'
  }
  return result
}
