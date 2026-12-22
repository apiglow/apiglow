export function extractDemoConfig(html) {
  const m = /<script id="api-doc-config" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
  if (!m) throw new Error('no api-doc-config block found')
  return JSON.parse(m[1])
}

const ALLOWED = /^openapi\.specs\.\d+\.docsPages\b/

export function demoConfigDelta(configA, configB) {
  const deltas = []
  walk(configA, configB, '', deltas)
  return deltas.filter((path) => !ALLOWED.test(path))
}

function walk(a, b, path, out) {
  if (Object.is(a, b)) return
  const kind = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)
  if (kind(a) !== kind(b)) {
    out.push(path || '(root)')
    return
  }
  if (kind(a) === 'object' || kind(a) === 'array') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const key of keys) {
      const sub = path ? `${path}.${key}` : key
      if (!(key in a) || !(key in b)) out.push(sub)
      else walk(a[key], b[key], sub, out)
    }
    return
  }
  out.push(path || '(root)')
}
