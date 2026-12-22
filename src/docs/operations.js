const METHOD_PATH = /^([A-Za-z]+)[ \t]+(\S.*)$/

export function buildOperationIndex(model) {
  const byOperationId = new Map()
  const byMethodPath = new Map()
  for (const op of [...(model?.operations ?? []), ...(model?.webhooks ?? [])]) {
    if (op.operationId && !byOperationId.has(op.operationId)) byOperationId.set(op.operationId, op)
    const key = `${op.method.toLowerCase()} ${op.path}`
    if (!byMethodPath.has(key)) byMethodPath.set(key, op)
  }
  return { byOperationId, byMethodPath }
}

// marked percent-encodes the space in a link destination (`GET%20/pets`).
function decoded(ref) {
  try {
    return decodeURIComponent(ref)
  } catch {
    return ref
  }
}

export function resolveOperationRef(index, ref) {
  const cleaned = decoded(String(ref ?? '').trim())
  if (!cleaned || !index) return null
  const direct = index.byOperationId.get(cleaned)
  if (direct) return direct
  const parts = METHOD_PATH.exec(cleaned)
  if (!parts) return null
  return index.byMethodPath.get(`${parts[1].toLowerCase()} ${parts[2].trim()}`) ?? null
}

let activeIndex = null

export function setOperationIndex(index) {
  activeIndex = index ?? null
}

export function lookupOperation(ref) {
  return resolveOperationRef(activeIndex, ref)
}
