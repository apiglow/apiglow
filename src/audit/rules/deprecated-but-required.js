import { listOf } from '../../openapi/model.js'
import { componentNames, placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { toolInputs, toolOperations, walkInputSchema } from '../tool-inputs.js'
import { isObject } from '../value-check.js'

export const deprecatedButRequired = {
  id: 'deprecated-but-required',
  category: 'deprecation',
  severity: 'warning',
  run(ctx, check) {
    const components = componentNames(ctx.document, 'parameters')
    const seenParameters = new Set()
    const requestSchemas = new Set()
    for (const entry of toolOperations(ctx)) {
      for (const { param, dataPath } of entry.parameters) {
        if (param.deprecated !== true || param.in === 'path' || seenParameters.has(param)) continue
        seenParameters.add(param)
        const name = components.get(param)
        const at = name === undefined ? dataPath : pointer('components', 'parameters', name)
        const target = name === undefined ? { op: entry } : placeOf(ctx.operations, at)
        check(param.required !== true, {
          ...target,
          dataPath: at,
          params: { name: typeof param.name === 'string' ? param.name : '' },
        })
      }
      for (const input of toolInputs(entry)) {
        if (input.kind === 'body') walkInputSchema(input.schema, '', () => {}, requestSchemas)
      }
    }

    for (const { schema, dataPath, op, location } of ctx.schemas) {
      if (!requestSchemas.has(schema) || !isObject(schema.properties)) continue
      const required = new Set(listOf(schema.required))
      for (const [name, property] of Object.entries(schema.properties)) {
        if (!isObject(property) || property.deprecated !== true) continue
        if (property.readOnly === true) continue
        check(!required.has(name), {
          op,
          location,
          dataPath: `${dataPath}${pointer('properties', name)}`,
          params: { name },
        })
      }
    }
  },
}
