const MAX_DEPTH = 8

export function mergeAllOf(schema, ancestors = new Set()) {
  if (schema?.kind !== 'composite' || schema.composite?.keyword !== 'allOf') return null
  if (ancestors.has(schema) || ancestors.size >= MAX_DEPTH) return null
  ancestors.add(schema)
  try {
    const byName = new Map()
    const add = (properties) => {
      for (const property of properties ?? []) {
        const before = byName.get(property.name)
        byName.set(
          property.name,
          before ? { ...property, required: property.required || before.required } : property,
        )
      }
    }
    for (const member of schema.composite.variants) {
      const object = member?.kind === 'object' ? member : mergeAllOf(member, ancestors)
      if (!object) return null
      add(object.properties)
    }
    add(schema.properties)
    const { composite, ...rest } = schema
    return { ...rest, type: 'object', kind: 'object', properties: [...byName.values()] }
  } finally {
    ancestors.delete(schema)
  }
}
