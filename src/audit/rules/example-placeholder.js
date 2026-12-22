import { placeOf } from '../locate.js'
import { isPlaceholderExample } from '../placeholder-example.js'
import { pointer } from '../pointer.js'
import { nodeAt } from '../ref-pointer.js'
import { describeValue } from '../value-check.js'

export const examplePlaceholder = {
  id: 'example-placeholder',
  category: 'completeness',
  severity: 'info',
  run(ctx, check) {
    const owners = new Map()
    const judge = (value, schema, dataPath) => {
      if (value === undefined) return
      // `placeOf` and `describeValue` on a finding only: a large document holds thousands of
      // examples.
      if (!isPlaceholderExample(value, schema)) return check(true, { dataPath })
      check(false, {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: { value: describeValue(value) },
      })
    }
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Parameter' || type === 'Header' || type === 'MediaType') {
        const schema = ownSchema(ctx, node, dataPath)
        judge(node.example, schema, `${dataPath}/example`)
        if (node.examples && typeof node.examples === 'object') {
          for (const example of Object.values(node.examples)) {
            if (example && typeof example === 'object') owners.set(example, schema)
          }
        }
      } else if (type === 'Example') {
        const schema = owners.get(node)
        judge(node.value, schema, `${dataPath}/value`)
        judge(node.dataValue, schema, `${dataPath}/dataValue`)
      } else if (type === 'Schema') {
        judge(node.example, node, `${dataPath}/example`)
        if (Array.isArray(node.examples)) {
          for (const [index, value] of node.examples.entries()) {
            judge(value, node, `${dataPath}${pointer('examples', index)}`)
          }
        }
      }
    }
  },
}

function ownSchema(ctx, node, dataPath) {
  if (node.schema === undefined && node.itemSchema === undefined) return undefined
  const key = node.schema !== undefined ? 'schema' : 'itemSchema'
  return nodeAt(ctx.document, `${dataPath}/${key}`)
}
