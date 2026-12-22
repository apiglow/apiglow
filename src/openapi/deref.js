import { unescapePointerToken } from '../scenarios/pointer.js'
import { childPosition, PAYLOAD, ROOT } from './payload.js'

export class DerefBailout extends Error {}

const bail = () => {
  throw new DerefBailout()
}

// The pointer is a URI fragment: percent-decode before unescaping `~1` and `~0`.
function segments(ref) {
  if (ref === '#' || ref === '#/') return []
  if (!ref.startsWith('#/')) bail()
  return ref
    .slice(2)
    .split('/')
    .map((raw) => {
      let token = raw
      if (token.includes('%')) {
        try {
          token = decodeURIComponent(token)
        } catch {
          bail()
        }
      }
      return unescapePointerToken(token)
    })
}

const isRefNode = (node) =>
  node !== null && typeof node === 'object' && typeof node.$ref === 'string'

// On DerefBailout `root` is left half-substituted: the caller must fall back on a fresh document.
export function dereferenceInternal(root) {
  const resolved = new Map()
  const resolving = new Set()

  const lookup = (ref) => {
    if (resolved.has(ref)) return resolved.get(ref)
    if (resolving.has(ref)) bail()
    resolving.add(ref)
    let node = root
    for (const key of segments(ref)) {
      if (isRefNode(node)) bail()
      node = node == null ? undefined : node[key]
      if (node === undefined) break
    }
    const target = node === undefined ? MISSING : isRefNode(node) ? lookup(node.$ref) : node
    resolving.delete(ref)
    resolved.set(ref, target)
    return target
  }

  // A `$ref` without siblings becomes the target itself, not a copy: cycle detection and schema
  // names rely on its identity.
  const replacement = (ref) => {
    const target = lookup(ref.$ref)
    if (target === MISSING) return ref
    const keys = Object.keys(ref)
    if (keys.length === 1 || !isPlainObject(target)) return target
    const merged = { ...target }
    for (const key of keys) if (key !== '$ref') merged[key] = ref[key]
    return merged
  }

  const seen = new Set()
  const walk = (node, position) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    for (const key of Array.isArray(node) ? node.keys() : Object.keys(node)) {
      const child = node[key]
      const next = childPosition(position, key, child)
      if (next === PAYLOAD) continue
      if (isRefNode(child)) {
        node[key] = replacement(child)
        if (node[key] === child) continue
      }
      walk(node[key], next)
    }
  }
  walk(root, ROOT)
  return root
}

const MISSING = Symbol('missing')

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
