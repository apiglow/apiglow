import { AMBIGUOUS, dominantStyle, nameStyle } from '../casing.js'
import { pointer } from '../pointer.js'

export const pathStyle = {
  id: 'path-style',
  category: 'consistency',
  severity: 'info',
  run(ctx, check) {
    const paths = Object.keys(ctx.document.paths ?? {})
    const styles = new Map()
    for (const path of paths) {
      for (const segment of staticSegments(path)) {
        if (!styles.has(segment)) styles.set(segment, nameStyle(segment))
      }
    }
    const dominant = dominantStyle(styles.values())
    if (!dominant) return
    for (const path of paths) {
      const outlier = staticSegments(path).find((segment) => {
        const style = styles.get(segment)
        return style && style !== AMBIGUOUS && style !== dominant
      })
      check(!outlier, {
        op: operationAt(ctx, path),
        location: path,
        dataPath: pointer('paths', path),
        params: { segment: outlier ?? '', style: outlier ? styles.get(outlier) : '', dominant },
      })
    }
  },
}

function operationAt(ctx, path) {
  const declared = ctx.operations.filter(
    (entry) => entry.kind === 'operation' && entry.path === path,
  )
  return declared.find((entry) => !entry.hidden) ?? declared[0] ?? null
}

function staticSegments(path) {
  return String(path)
    .split('/')
    .filter((segment) => segment && !segment.includes('{'))
}
