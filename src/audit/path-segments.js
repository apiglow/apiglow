import { pointer } from './pointer.js'

export function pathSegments(path) {
  return String(path)
    .split('/')
    .slice(1)
    .map((text) => ({ text, templated: text.includes('{') }))
}

export function pathTarget(ctx, path) {
  const declared = ctx.operations.filter(
    (entry) => entry.kind === 'operation' && entry.path === path,
  )
  return {
    op: declared.find((entry) => !entry.hidden) ?? declared[0] ?? null,
    location: path,
    dataPath: pointer('paths', path),
  }
}

export function pathKeys(ctx) {
  const paths = ctx.source?.paths
  if (!paths || typeof paths !== 'object' || Array.isArray(paths)) return []
  return Object.keys(paths).filter((key) => !key.startsWith('x-'))
}
