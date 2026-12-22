import { pathKeys, pathTarget } from '../path-segments.js'
import { wellFormed } from '../path-template.js'

export const pathSyntax = {
  id: 'path-syntax',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const path of pathKeys(ctx)) {
      if (wellFormed(path)) continue
      check(false, { ...pathTarget(ctx, path), params: { path } })
    }
  },
}
