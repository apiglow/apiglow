import { interpolate } from '../env/interpolate.js'

export function credentialFields(scheme) {
  if (scheme.type === 'http' && scheme.scheme === 'basic') {
    return [
      { name: `auth.${scheme.name}.username`, kind: 'username', sensitive: false },
      { name: `auth.${scheme.name}.password`, kind: 'password', sensitive: true },
    ]
  }
  const KIND = { apiKey: 'apiKey', mutualTLS: 'credential' }
  return [{ name: `auth.${scheme.name}`, kind: KIND[scheme.type] ?? 'token', sensitive: true }]
}

export function suggestedVariables(scheme) {
  return credentialFields(scheme).map((field) => field.name)
}

export function credentialsStatus(scheme, variables) {
  return suggestedVariables(scheme).map((name) => {
    const variable = variables[name]
    const set = variable != null && variable.value !== ''
    return { name, set, sensitive: variable?.sensitive === true, value: set ? variable.value : '' }
  })
}

export function platformLimits(scheme) {
  const limits = []
  if (scheme.type === 'mutualTLS') limits.push('mutualTLS')
  if ((scheme.flows ?? []).some((flow) => flow.key === 'deviceAuthorization'))
    limits.push('deviceAuthorization')
  return limits
}

// A root `security: []` does not count as declared, unlike one on the operation: generators emit
// it by default.
export function securityRequirements(own, root) {
  const list = Array.isArray(own) ? own : Array.isArray(root) ? root : []
  const alternatives = list.filter(
    (entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry),
  )
  return {
    alternatives,
    declared: list.length > 0 || Array.isArray(own),
    anonymous: !list.length || alternatives.some((entry) => !Object.keys(entry).length),
  }
}

export function applicableSchemes(model, op) {
  const { alternatives } = securityRequirements(op.security, model.security)
  const byName = new Map(model.securitySchemes.map((s) => [s.name, s]))
  const schemes = []
  let optional = false
  for (const requirement of alternatives) {
    const names = Object.keys(requirement)
    if (!names.length) {
      optional = true
      continue
    }
    for (const name of names) {
      const scheme = byName.get(name)
      if (scheme && !schemes.includes(scheme)) schemes.push(scheme)
    }
  }
  return { schemes, optional }
}

export function buildAuthInjection(scheme, variables) {
  const out = { headers: {}, query: {}, cookies: {}, missing: [], used: [] }
  const resolve = (template) => {
    const r = interpolate(template, variables)
    out.missing.push(...r.missing)
    out.used.push(...r.used)
    return r.value
  }

  switch (scheme.type) {
    case 'http': {
      if (scheme.scheme === 'basic') {
        const username = resolve(`{{auth.${scheme.name}.username}}`)
        const password = resolve(`{{auth.${scheme.name}.password}}`)
        if (!out.missing.length) {
          const encoded = `Basic ${btoa(`${username}:${password}`)}`
          out.headers.Authorization = encoded
          // The encoded pair is a secret too: listed so that redaction covers the header.
          out.used.push({ name: `auth.${scheme.name}`, value: encoded, sensitive: true })
        }
      } else {
        const token = resolve(`{{auth.${scheme.name}}}`)
        if (!out.missing.length) {
          const prefix = !scheme.scheme || scheme.scheme === 'bearer' ? 'Bearer' : scheme.scheme
          out.headers.Authorization = `${prefix} ${token}`
        }
      }
      break
    }
    case 'apiKey': {
      const value = resolve(`{{auth.${scheme.name}}}`)
      if (!out.missing.length && scheme.paramName) {
        if (scheme.in === 'query') out.query[scheme.paramName] = value
        else if (scheme.in === 'cookie') out.cookies[scheme.paramName] = value
        else out.headers[scheme.paramName] = value
      }
      break
    }
    case 'oauth2':
    case 'openIdConnect': {
      const token = resolve(`{{auth.${scheme.name}}}`)
      if (!out.missing.length) out.headers.Authorization = `Bearer ${token}`
      break
    }
    default:
      break
  }
  return out
}
