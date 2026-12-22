import { isSpdxExpression } from '../spdx.js'

export const licenseIdentifierSpdx = {
  id: 'license-identifier-spdx',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    const identifier = ctx.source?.info?.license?.identifier
    if (ctx.version.minor < 1 || typeof identifier !== 'string') return
    if (isSpdxExpression(identifier)) return
    check(false, {
      location: 'info.license.identifier',
      dataPath: '/info/license/identifier',
      params: { identifier },
    })
  },
}
