import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

export const exampleHasRef = {
  id: 'example-has-ref',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const report = (value, dataPath) => {
      if (!isLoneRef(value)) return
      check(false, { ...placeOf(ctx.operations, dataPath), dataPath, params: { ref: value.$ref } })
    }
    for (const { type, node, dataPath } of ctx.objects) {
      if (type === 'Parameter' || type === 'Header' || type === 'MediaType') {
        report(node.example, `${dataPath}/example`)
      } else if (type === 'Example') {
        report(node.value, `${dataPath}/value`)
        report(node.dataValue, `${dataPath}/dataValue`)
      } else if (type === 'Schema') {
        report(node.example, `${dataPath}/example`)
        if (Array.isArray(node.examples)) {
          for (const [index, value] of node.examples.entries()) {
            report(value, `${dataPath}${pointer('examples', index)}`)
          }
        }
      }
    }
  },
}

function isLoneRef(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.$ref === 'string' &&
    Object.keys(value).length === 1
  )
}
