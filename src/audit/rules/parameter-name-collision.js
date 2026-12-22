import { bodyKind } from '../../openapi/body-kind.js'
import { sentProperties } from '../body-properties.js'
import { toolInputs, toolOperations } from '../tool-inputs.js'

export const parameterNameCollision = {
  id: 'parameter-name-collision',
  category: 'agent',
  severity: 'warning',
  run(ctx, check) {
    for (const entry of toolOperations(ctx)) {
      const inputs = operationInputs(entry)
      if (inputs.length < 2) continue
      const groups = new Map()
      for (const input of inputs) {
        const key = input.name.toLowerCase()
        groups.set(key, [...(groups.get(key) ?? []), input])
      }
      let clashes = 0
      for (const group of groups.values()) {
        const pair = firstClash(group)
        if (!pair) continue
        clashes += 1
        const [first, second] = pair
        check(false, {
          op: entry,
          dataPath: second.dataPath,
          params: { name: second.name, first: first.location, second: second.location },
        })
      }
      if (!clashes) check(true, { op: entry })
    }
  },
}

const FLATTENED = new Set(['json', 'multipart', 'urlencoded'])

function operationInputs(entry) {
  const inputs = []
  for (const { param, dataPath } of entry.parameters) {
    if (typeof param.name !== 'string' || typeof param.in !== 'string') continue
    inputs.push({ name: param.name, location: param.in, dataPath })
  }
  const bodyNames = new Set()
  for (const input of toolInputs(entry)) {
    if (input.kind !== 'body') continue
    if (!FLATTENED.has(bodyKind({ mediaType: input.mediaType, schema: input.schema }))) continue
    for (const { name, dataPath } of sentProperties(input.schema, input.dataPath)) {
      if (bodyNames.has(name)) continue
      bodyNames.add(name)
      inputs.push({ name, location: 'body', dataPath })
    }
  }
  return inputs
}

function firstClash(group) {
  for (let j = 1; j < group.length; j += 1) {
    for (let i = 0; i < j; i += 1) {
      if (clash(group[i], group[j])) return [group[i], group[j]]
    }
  }
  return null
}

function clash(a, b) {
  if (a.location === 'body' && b.location === 'body') return false
  if (a.location !== b.location) return true
  return a.location !== 'header' && a.name !== b.name
}
