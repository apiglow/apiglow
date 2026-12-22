import { pointer } from '../pointer.js'

const SECTIONS = [
  'schemas',
  'responses',
  'parameters',
  'examples',
  'requestBodies',
  'headers',
  'securitySchemes',
  'links',
  'callbacks',
  'pathItems',
]

export const unusedComponent = {
  id: 'unused-component',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const refs = collectRefs(ctx.source)
    const schemes = collectSecurityNames(ctx.source)
    for (const section of SECTIONS) {
      const components = ctx.source.components?.[section]
      if (!components || typeof components !== 'object') continue
      for (const name of Object.keys(components)) {
        const used =
          section === 'securitySchemes'
            ? schemes.has(name)
            : refs.has(`#/components/${section}/${name}`)
        check(used, {
          location: `components.${section}.${name}`,
          dataPath: pointer('components', section, name),
          params: { section, name },
        })
      }
    }
  },
}

function collectRefs(source) {
  const refs = new Set()
  walk(source, (node) => {
    if (typeof node.$ref === 'string') refs.add(node.$ref)
  })
  return refs
}

function collectSecurityNames(source) {
  const names = new Set()
  walk(source, (node) => {
    if (!Array.isArray(node.security)) return
    for (const requirement of node.security) {
      if (requirement && typeof requirement === 'object') {
        for (const name of Object.keys(requirement)) names.add(name)
      }
    }
  })
  return names
}

const MAX_DEPTH = 40

function walk(value, visit, seen = new Set(), depth = 0) {
  if (!value || typeof value !== 'object') return
  if (depth > MAX_DEPTH || seen.has(value)) return
  seen.add(value)
  if (!Array.isArray(value)) visit(value)
  for (const child of Object.values(value)) walk(child, visit, seen, depth + 1)
}
