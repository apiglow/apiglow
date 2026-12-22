export const HIDE_EXTENSION = 'x-apiglow-hide'

const METHOD_PATH_RE = /^([a-z]+)\s+(\/.*)$/i

export function compileHideRules(patterns) {
  const rules = []
  for (const raw of Array.isArray(patterns) ? patterns : []) {
    const pattern = String(raw ?? '').trim()
    if (!pattern) continue

    if (/^tag:/i.test(pattern)) {
      const tag = pattern.slice(4).trim()
      if (tag) rules.push((c) => c.tags.includes(tag))
      continue
    }

    const methodPath = METHOD_PATH_RE.exec(pattern)
    if (methodPath) {
      const method = methodPath[1].toLowerCase()
      const path = globToRegExp(methodPath[2])
      rules.push((c) => c.method === method && path.test(c.path))
      continue
    }

    if (pattern.startsWith('/')) {
      const path = globToRegExp(pattern)
      rules.push((c) => path.test(c.path))
      continue
    }

    const id = globToRegExp(pattern)
    rules.push((c) => id.test(c.id) || (c.operationId !== undefined && id.test(c.operationId)))
  }
  if (!rules.length) return () => false
  return (candidate) => rules.some((rule) => rule(candidate))
}

function globToRegExp(pattern) {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${source}$`)
}
