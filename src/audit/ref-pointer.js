import { unescapePointerToken } from '../scenarios/pointer.js'

export function nodeAt(root, dataPath) {
  let node = root
  if (!dataPath) return node
  for (const token of dataPath.slice(1).split('/')) {
    const key = unescapePointerToken(token)
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined
    node = node[key]
  }
  return node
}

export function lastToken(dataPath) {
  return unescapePointerToken(dataPath.slice(dataPath.lastIndexOf('/') + 1))
}

export function internalTarget(ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#')) return null
  if (ref === '#') return ''
  if (!ref.startsWith('#/')) return null
  try {
    return decodeURIComponent(ref.slice(1))
  } catch {
    return null
  }
}
