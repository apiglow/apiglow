import { pointer } from '../pointer.js'
import { isSubstantive } from '../text.js'

export const securitySchemeDescribed = {
  id: 'security-scheme-described',
  category: 'readiness',
  severity: 'info',
  run(ctx, check) {
    for (const [name, scheme] of Object.entries(ctx.document.components?.securitySchemes ?? {})) {
      if (!scheme || typeof scheme !== 'object') continue
      check(isSubstantive(scheme.description, { name }), {
        location: `components.securitySchemes.${name}`,
        dataPath: pointer('components', 'securitySchemes', name),
        params: { name },
      })
    }
  },
}
