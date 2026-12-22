import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'

const TEMPLATE = /\{([^{}]+)\}/g

export const serverVariables = {
  id: 'server-variables',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const minor = ctx.version.minor
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Server' || typeof node.url !== 'string') continue
      const report = (at, name) =>
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { name, url: node.url },
        })
      const variables =
        node.variables && typeof node.variables === 'object' && !Array.isArray(node.variables)
          ? node.variables
          : {}
      const names = new Set([...node.url.matchAll(TEMPLATE)].map(([, name]) => name))
      for (const name of names) {
        if (!Object.hasOwn(variables, name)) report(`${dataPath}/url`, name)
      }
      if (minor < 1) continue
      for (const [name, variable] of Object.entries(variables)) {
        if (!variable || typeof variable !== 'object' || !Array.isArray(variable.enum)) continue
        const at = `${dataPath}${pointer('variables', name)}`
        if (!variable.enum.length) report(`${at}/enum`, name)
        else if (typeof variable.default === 'string' && !variable.enum.includes(variable.default))
          report(`${at}/default`, name)
      }
    }
  },
}
