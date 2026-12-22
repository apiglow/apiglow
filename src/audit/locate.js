import { unescapePointerToken } from '../scenarios/pointer.js'
import { isObject } from './value-check.js'

export function placeOf(operations, dataPath) {
  let op = null
  for (const entry of operations) {
    if (dataPath !== entry.pointer && !dataPath.startsWith(`${entry.pointer}/`)) continue
    if (!op || entry.pointer.length > op.pointer.length) op = entry
  }
  return op ? { op, location: undefined } : { op: null, location: locationOf(dataPath) }
}

function locationOf(dataPath) {
  const segments = dataPath ? dataPath.slice(1).split('/').map(unescapePointerToken) : []
  const [root, section, name] = segments
  if (root === 'components' && name !== undefined) return `components.${section}.${name}`
  if ((root === 'paths' || root === 'webhooks') && section !== undefined) return section
  return segments.join('.')
}

export function componentNames(document, section) {
  const names = new Map()
  const declared = document.components?.[section]
  if (!isObject(declared)) return names
  for (const [name, component] of Object.entries(declared)) {
    if (isObject(component) && !names.has(component)) names.set(component, name)
  }
  return names
}

export function sentByTheApi(dataPath) {
  return dataPath.startsWith('/webhooks/') || dataPath.includes('/callbacks/')
}
