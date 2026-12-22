import { pathKeys, pathSegments, pathTarget } from '../path-segments.js'
import { wellFormed } from '../path-template.js'

export const pathsIdentical = {
  id: 'paths-identical',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    const first = new Map()
    for (const path of pathKeys(ctx).filter(wellFormed)) {
      const shape = pathSegments(path)
        .map((segment) =>
          segment.templated ? segment.text.replace(/\{[^{}]*\}/g, '{}') : segment.text,
        )
        .join('/')
      if (!first.has(shape)) {
        first.set(shape, path)
        continue
      }
      check(false, { ...pathTarget(ctx, path), params: { path, other: first.get(shape) } })
    }
  },
}
