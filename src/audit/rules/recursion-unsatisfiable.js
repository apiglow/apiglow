import { listOf } from '../../openapi/model.js'

const MAX_ALLOF_DEPTH = 8

export const recursionUnsatisfiable = {
  id: 'recursion-unsatisfiable',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const index = new Map(ctx.schemas.map((entry, i) => [entry.schema, i]))
    const edges = (schema) =>
      requiredTargets(schema)
        .map(({ target, property }) => ({ to: index.get(target), property }))
        .filter(({ to }) => to !== undefined)
    for (const component of stronglyConnected(ctx.schemas.length, (i) =>
      edges(ctx.schemas[i].schema),
    )) {
      const first = Math.min(...component.nodes)
      const { schema, dataPath, op, location } = ctx.schemas[first]
      const property = edges(schema).find(({ to }) => component.nodes.has(to))?.property
      check(false, { op, location, dataPath, params: { property } })
    }
  },
}

function requiredTargets(schema) {
  const parts = []
  const gather = (part, depth) => {
    if (!part || typeof part !== 'object' || depth > MAX_ALLOF_DEPTH || parts.includes(part)) return
    parts.push(part)
    for (const member of listOf(part.allOf)) gather(member, depth + 1)
  }
  gather(schema, 0)
  const properties = {}
  for (const part of parts) {
    if (part.properties && typeof part.properties === 'object')
      Object.assign(properties, part.properties)
  }
  const targets = []
  for (const part of parts) {
    for (const name of listOf(part.required)) {
      if (typeof name !== 'string') continue
      const target = forcedObject(properties[name])
      if (target) targets.push({ target, property: name })
    }
  }
  return targets
}

function forcedObject(schema) {
  const seen = new Set()
  let current = schema
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current)
    if (nullable(current) || Array.isArray(current.oneOf) || Array.isArray(current.anyOf))
      return null
    const types = Array.isArray(current.type)
      ? current.type
      : current.type === undefined
        ? []
        : [current.type]
    if (types.length === 1 && types[0] === 'array') {
      if (!(typeof current.minItems === 'number' && current.minItems >= 1)) return null
      current = current.items
      continue
    }
    if (types.length) return types.length === 1 && types[0] === 'object' ? current : null
    return current.properties || current.allOf || current.required ? current : null
  }
  return null
}

function nullable(schema) {
  if (schema.nullable === true || schema.type === 'null') return true
  return Array.isArray(schema.type) && schema.type.includes('null')
}

// Tarjan's algorithm, iterative: recursion could overflow the stack on a deep schema graph.
function stronglyConnected(count, edgesOf) {
  const indexOf = new Array(count).fill(-1)
  const low = new Array(count).fill(0)
  const onStack = new Array(count).fill(false)
  const stack = []
  const found = []
  let next = 0
  for (let root = 0; root < count; root++) {
    if (indexOf[root] !== -1) continue
    const work = [{ node: root, edges: null, at: 0 }]
    while (work.length) {
      const frame = work.at(-1)
      if (frame.edges === null) {
        frame.edges = edgesOf(frame.node)
        indexOf[frame.node] = low[frame.node] = next++
        stack.push(frame.node)
        onStack[frame.node] = true
      }
      if (frame.at < frame.edges.length) {
        const { to } = frame.edges[frame.at++]
        if (indexOf[to] === -1) work.push({ node: to, edges: null, at: 0 })
        else if (onStack[to]) low[frame.node] = Math.min(low[frame.node], indexOf[to])
        continue
      }
      work.pop()
      const parent = work.at(-1)
      if (parent) low[parent.node] = Math.min(low[parent.node], low[frame.node])
      if (low[frame.node] !== indexOf[frame.node]) continue
      const nodes = new Set()
      let member
      do {
        member = stack.pop()
        onStack[member] = false
        nodes.add(member)
      } while (member !== frame.node)
      const looped = nodes.size > 1 || frame.edges.some(({ to }) => to === frame.node)
      if (looped) found.push({ nodes })
    }
  }
  return found
}
