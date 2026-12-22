import { listOf } from '../../openapi/model.js'
import { isObject } from '../value-check.js'

const MAX_DEPTH = 16

export const discriminatorProperty = {
  id: 'discriminator-property',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const children = childrenByParent(ctx.document.components?.schemas)
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const discriminator = schema.discriminator
      if (!discriminator || typeof discriminator !== 'object') continue
      const property = discriminator.propertyName
      if (typeof property !== 'string') continue
      const own = shapeOf(schema)
      const variants = [...listOf(schema.oneOf), ...listOf(schema.anyOf)].filter(isObject)
      const others = variants.length ? variants : (children.get(schema) ?? [])
      const everyVariant = (test) =>
        others.length > 0 && others.every((variant) => test(shapeOf(variant)))
      const declared =
        own.properties.has(property) || everyVariant((shape) => shape.properties.has(property))
      const required =
        own.required.has(property) || everyVariant((shape) => shape.required.has(property))
      const optionalAllowed = ctx.version.minor >= 2 && discriminator.defaultMapping !== undefined
      if (declared && (required || optionalAllowed)) continue
      check(false, {
        op,
        location,
        dataPath: `${dataPath}/discriminator/propertyName`,
        params: { property },
      })
    }
  },
}

function shapeOf(
  schema,
  depth = 0,
  seen = new Set(),
  shape = { properties: new Set(), required: new Set() },
) {
  if (!isObject(schema) || seen.has(schema) || depth > MAX_DEPTH) return shape
  seen.add(schema)
  if (isObject(schema.properties))
    for (const name of Object.keys(schema.properties)) shape.properties.add(name)
  for (const name of listOf(schema.required)) if (typeof name === 'string') shape.required.add(name)
  for (const part of listOf(schema.allOf)) shapeOf(part, depth + 1, seen, shape)
  return shape
}

function childrenByParent(components) {
  const children = new Map()
  if (!isObject(components)) return children
  for (const schema of Object.values(components)) {
    if (!isObject(schema)) continue
    for (const part of listOf(schema.allOf)) {
      if (!isObject(part)) continue
      if (!children.has(part)) children.set(part, [])
      children.get(part).push(schema)
    }
  }
  return children
}
