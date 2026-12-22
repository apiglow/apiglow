import { pointer } from './pointer.js'

export function* deprecableElements(ctx) {
  for (const entry of ctx.operations) yield { node: entry.op, target: { op: entry } }

  const seen = new Set()
  for (const entry of ctx.operations) {
    for (const { param, dataPath } of entry.parameters) {
      if (!param || typeof param !== 'object' || seen.has(param)) continue
      seen.add(param)
      yield { node: param, target: { op: entry, dataPath } }
    }
  }

  for (const { schema, dataPath, op, location } of ctx.schemas) {
    yield { node: schema, target: { op, location, dataPath } }
  }

  for (const [name, scheme] of Object.entries(ctx.document.components?.securitySchemes ?? {})) {
    if (!scheme || typeof scheme !== 'object') continue
    yield {
      node: scheme,
      target: {
        location: `components.securitySchemes.${name}`,
        dataPath: pointer('components', 'securitySchemes', name),
      },
    }
  }
}

export function isDeprecated(node) {
  return node.deprecated === true
}
