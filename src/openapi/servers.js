const VARIABLE = /\{([^{}]+)\}/g

export function serverUrl(server, base = server?.base) {
  const url = String(server?.url ?? '').replace(VARIABLE, (match, name) => {
    const variable = declared(server, name)
    return variable?.default != null ? String(variable.default) : match
  })
  return resolveAgainst(url, base)
}

export function serverTemplate(server, base = server?.base) {
  return resolveTemplate(
    server,
    base,
    (name) => Boolean(declared(server, name)),
    (name) => `{{${name}}}`,
  )
}

export function serverAddress(server, base = server?.base) {
  return resolveTemplate(
    server,
    base,
    () => true,
    (name) => `{${name}}`,
  )
}

// The placeholder must survive URL parsing in a scheme, a host or a path: lowercase letters,
// digits and hyphens only.
function resolveTemplate(server, base, keeps, render) {
  const names = []
  const url = String(server?.url ?? '').replace(VARIABLE, (match, name) => {
    if (!keeps(name)) return match
    names.push(name)
    return `apiglow-var-${names.length - 1}-`
  })
  return resolveAgainst(url, base).replace(/apiglow-var-(\d+)-/g, (_, index) =>
    render(names[Number(index)]),
  )
}

function declared(server, name) {
  return (server?.variables ?? []).find((variable) => variable.name === name)
}

function resolveAgainst(url, base) {
  if (!base) return url
  try {
    return new URL(url, base).href
  } catch {
    return url
  }
}
