const TEMPLATE_RE = /\{([^{}]+)\}/g

export function templateNames(path) {
  return [...String(path).matchAll(TEMPLATE_RE)].map((match) => match[1])
}

export function wellFormed(path) {
  if (!path.startsWith('/') || /[?#]/.test(path)) return false
  const names = new Set()
  let open = -1
  for (let i = 0; i < path.length; i += 1) {
    if (path[i] === '{') {
      if (open >= 0) return false
      open = i
    } else if (path[i] === '}') {
      if (open < 0 || i === open + 1) return false
      const name = path.slice(open + 1, i)
      if (names.has(name)) return false
      names.add(name)
      open = -1
    }
  }
  return open < 0
}
