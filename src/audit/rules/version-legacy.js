export const versionLegacy = {
  id: 'version-legacy',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const covers = (since) =>
      ctx.version.major > 3 || (ctx.version.major === 3 && ctx.version.minor >= since)
    const modern = covers(1)
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      for (const found of legacyConstructs(schema, modern)) {
        const { construct, replacement, path, since = 1, severity } = found
        check(!covers(since), {
          op,
          location,
          severity,
          dataPath: `${dataPath}/${path ?? construct}`,
          params: { construct, replacement, declared: ctx.version.raw },
        })
      }
    }
  },
}

function* legacyConstructs(schema, modern) {
  if (schema.nullable === true) {
    yield { construct: 'nullable', replacement: nullRewrite(schema) }
  }
  if (schema['x-nullable'] === true) {
    yield {
      construct: 'x-nullable',
      replacement: modern ? nullRewrite(schema) : 'nullable: true',
      since: 0,
    }
  }
  for (const [bound, partner] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ]) {
    if (typeof schema[bound] !== 'boolean' || typeof schema[partner] !== 'number') continue
    yield {
      construct: bound,
      replacement: `${schema[bound] ? bound : partner}: ${schema[partner]}`,
    }
  }
  if (schema.example !== undefined) {
    yield {
      construct: 'example',
      replacement: `examples: [${inline(schema.example)}]`,
      severity: 'info',
    }
  }
  if (schema.xml?.attribute === true) {
    yield {
      construct: 'xml.attribute',
      replacement: "xml.nodeType: 'attribute'",
      path: 'xml/attribute',
      since: 2,
      severity: 'info',
    }
  }
  if (schema.xml?.wrapped === true) {
    yield {
      construct: 'xml.wrapped',
      replacement: "xml.nodeType: 'element'",
      path: 'xml/wrapped',
      since: 2,
      severity: 'info',
    }
  }
}

const INLINE_LIMIT = 200

function inline(value) {
  const text = JSON.stringify(value)
  return text !== undefined && text.length <= INLINE_LIMIT ? text : '...'
}

function nullRewrite(schema) {
  const { type } = schema
  const list = (types) => `type: [${types.map((t) => JSON.stringify(t)).join(', ')}]`
  if (typeof type === 'string') return list([type, 'null'])
  if (Array.isArray(type)) return list(type.includes('null') ? type : [...type, 'null'])
  const keyword = Array.isArray(schema.oneOf) ? 'oneOf' : 'anyOf'
  return Array.isArray(schema[keyword])
    ? `${keyword}: [..., { type: "null" }]`
    : 'anyOf: [{ ... }, { type: "null" }]'
}
