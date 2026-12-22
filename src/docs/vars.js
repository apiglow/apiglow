import { resolveVariable, splitVariables } from '../env/interpolate.js'

const ESCAPE = '\\'

// `masked` carries no value on purpose: the caller cannot leak what it never receives.
export function segmentVariables(source, variables = {}) {
  const segments = []
  let pending = ''
  const flush = () => {
    if (pending) segments.push({ kind: 'text', text: pending })
    pending = ''
  }
  for (const part of splitVariables(source)) {
    if (part.text !== undefined) {
      pending += part.text
      continue
    }
    if (pending.endsWith(ESCAPE)) {
      pending = pending.slice(0, -1) + part.raw
      continue
    }
    flush()
    const resolved = resolveVariable(variables[part.name])
    if (!resolved) segments.push({ kind: 'missing', name: part.name })
    else if (resolved.sensitive) segments.push({ kind: 'masked', name: part.name })
    else segments.push({ kind: 'value', name: part.name, value: resolved.value })
  }
  flush()
  return segments
}

// Coarse on purpose: a text holding only an escaped reference must pass too, to lose its
// backslash.
export function mayHoldVariables(text) {
  return String(text ?? '').includes('{{')
}
