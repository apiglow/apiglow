const VAR_RE = /\{\{\s*([\w.-]+)\s*\}\}/g

export function replaceVariables(template, replacer) {
  return String(template ?? '').replace(VAR_RE, (raw, name) => replacer(name, raw))
}

export function resolveVariable(entry) {
  if (entry === undefined || entry.value === undefined || entry.value === '') return null
  return { value: String(entry.value), sensitive: entry.sensitive === true }
}

export function interpolate(template, variables = {}) {
  const missing = new Set()
  const used = new Map()
  const value = replaceVariables(template, (name, raw) => {
    const resolved = resolveVariable(variables[name])
    if (!resolved) {
      missing.add(name)
      return raw
    }
    used.set(name, resolved)
    return resolved.value
  })
  return {
    value,
    missing: [...missing],
    used: [...used.entries()].map(([name, resolved]) => ({ name, ...resolved })),
  }
}

export function publishableUrl(template, variables = {}) {
  const { value, missing, used } = interpolate(template, variables)
  if (missing.length || used.some((variable) => variable.sensitive)) return null
  return value
}

export function splitVariables(template) {
  const source = String(template ?? '')
  const parts = []
  let last = 0
  for (const match of source.matchAll(VAR_RE)) {
    if (match.index > last) parts.push({ text: source.slice(last, match.index) })
    parts.push({ name: match[1], raw: match[0] })
    last = match.index + match[0].length
  }
  if (last < source.length) parts.push({ text: source.slice(last) })
  return parts
}

export function referencedVariables(template) {
  const names = new Set()
  for (const match of String(template ?? '').matchAll(VAR_RE)) names.add(match[1])
  return [...names]
}
