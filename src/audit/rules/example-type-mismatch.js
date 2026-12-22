import { pointer } from '../pointer.js'
import { operationContents } from '../schema-walk.js'
import { describeValue, isObject } from '../value-check.js'
import { sideOf, validateValue } from '../value-validate.js'

export const exampleTypeMismatch = {
  id: 'example-type-mismatch',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      for (const [value, path] of schemaExamples(schema, dataPath)) {
        checkValue(check, value, schema, { op, location, dataPath: path })
      }
    }
    for (const entry of ctx.operations) {
      const valued = entry.parameters.map(({ param, dataPath }) => [param, dataPath])
      for (const [status, response] of Object.entries(entry.op.responses ?? {})) {
        if (!isObject(response) || !isObject(response.headers)) continue
        for (const [name, header] of Object.entries(response.headers)) {
          valued.push([header, `${entry.pointer}${pointer('responses', status, 'headers', name)}`])
        }
      }
      for (const [node, dataPath] of valued) {
        for (const [value, path, schema] of valueExamples(node, dataPath)) {
          checkValue(check, value, schema, { op: entry, dataPath: path })
        }
      }
      for (const { content, dataPath } of operationContents(entry)) {
        const schema = schemaOf(content)
        if (!schema) continue
        for (const [value, path] of containerExamples(content, dataPath)) {
          checkValue(check, value, schema, { op: entry, dataPath: path })
        }
      }
    }
  },
}

function* valueExamples(node, dataPath) {
  if (!isObject(node)) return
  const media = isObject(node.content) ? Object.entries(node.content) : []
  const schema =
    schemaOf(node) ?? (media.length === 1 && isObject(media[0][1]) ? schemaOf(media[0][1]) : null)
  if (schema) {
    for (const [value, path] of containerExamples(node, dataPath)) yield [value, path, schema]
  }
  for (const [mediaType, content] of media) {
    const own = isObject(content) ? schemaOf(content) : null
    if (!own) continue
    const base = `${dataPath}${pointer('content', mediaType)}`
    for (const [value, path] of containerExamples(content, base)) yield [value, path, own]
  }
}

function schemaOf(node) {
  const schema = node.schema ?? node.itemSchema
  return isObject(schema) ? schema : null
}

function checkValue(check, value, schema, target) {
  if (isLoneRef(value)) return
  const { checked, failure } = validateValue(value, schema, { side: sideOf(target) })
  if (!checked) return
  check(!failure, {
    ...target,
    severity: failure?.severity,
    params: { value: describeValue(value), keyword: failure?.keyword, at: failure?.at },
  })
}

function* schemaExamples(schema, dataPath) {
  if (Array.isArray(schema.examples)) {
    for (const [index, value] of schema.examples.entries()) {
      yield [value, `${dataPath}/examples/${index}`]
    }
  }
  if (schema.example !== undefined) yield [schema.example, `${dataPath}/example`]
}

function* containerExamples(container, dataPath) {
  if (container.example !== undefined) yield [container.example, `${dataPath}/example`]
  if (!container.examples || typeof container.examples !== 'object') return
  if (Array.isArray(container.examples)) return
  for (const [name, example] of Object.entries(container.examples)) {
    if (!example || typeof example !== 'object') continue
    const field = example.value !== undefined ? 'value' : 'dataValue'
    if (example[field] === undefined) continue
    yield [example[field], `${dataPath}${pointer('examples', name, field)}`]
  }
}

function isLoneRef(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.$ref === 'string' &&
    Object.keys(value).length === 1
  )
}
