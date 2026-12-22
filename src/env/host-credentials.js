import { credentialFields, credentialsStatus } from '../openapi/auth.js'

export function expandCredentialMap(map, schemes = []) {
  const bySchemeName = new Map((schemes ?? []).map((scheme) => [scheme.name, scheme]))
  const values = {}
  const unknown = []
  const named = []
  for (const [schemeName, raw] of Object.entries(map ?? {})) {
    const scheme = bySchemeName.get(schemeName)
    if (!scheme) {
      unknown.push(schemeName)
      continue
    }
    named.push(schemeName)
    const fields = credentialFields(scheme).map((field) => field.name)
    for (const [name, value] of credentialEntries(schemeName, raw)) {
      if (!fields.includes(name)) {
        unknown.push(name)
        continue
      }
      values[name] = { value: String(value), sensitive: true }
    }
  }
  return { values, unknown, named }
}

function credentialEntries(schemeName, raw) {
  if (raw == null) return []
  if (typeof raw === 'object')
    return Object.entries(raw).map(([suffix, value]) => [`auth.${schemeName}.${suffix}`, value])
  return [[`auth.${schemeName}`, raw]]
}

export function effectiveVariables(hostValues, envValues, runValues = null) {
  const out = { ...hostValues }
  for (const [name, entry] of Object.entries(envValues ?? {})) {
    if (entry?.value === '' && name in out) continue
    out[name] = entry
  }
  return runValues ? { ...out, ...runValues } : out
}

export function voidCredentials(schemes = [], envValues = {}) {
  return (schemes ?? [])
    .flatMap((scheme) => credentialsStatus(scheme, envValues ?? {}))
    .filter((row) => !row.set)
    .map((row) => row.name)
}

export class HostCredentials extends EventTarget {
  #values = {}
  #provider = null
  #pending = null
  #specId = 'default'
  #schemes = []

  set context({ specId = 'default', schemes = [] } = {}) {
    this.#specId = specId
    this.#schemes = schemes ?? []
  }

  get hasProvider() {
    return this.#provider !== null
  }

  values() {
    return this.#values
  }

  covers(name) {
    return name in this.#values
  }

  supplied(used = []) {
    return used.some((entry) => {
      const held = this.#values[entry.name]
      return held != null && held.value === entry.value
    })
  }

  registerProvider(fn) {
    if (typeof fn !== 'function') {
      console.warn('[api-doc] registerCredentialsProvider expects a function — ignored')
      return
    }
    if (this.#provider) console.warn('[api-doc] credentials provider replaced')
    this.#provider = fn
    this.dispatchEvent(new Event('provider'))
  }

  set(map) {
    return this.#apply(map)
  }

  clear() {
    if (!Object.keys(this.#values).length) return false
    this.#values = {}
    this.dispatchEvent(new Event('change'))
    return true
  }

  async request(reason = 'manual', schemeName = undefined) {
    if (!this.#provider) return false
    if (this.#pending) return this.#pending
    this.#pending = this.#call(reason, schemeName).finally(() => {
      this.#pending = null
    })
    return this.#pending
  }

  async #call(reason, schemeName) {
    const context = {
      specId: this.#specId,
      reason,
      schemes: this.#descriptors(),
      schemeName,
    }
    let map = null
    try {
      map = await this.#provider(context)
    } catch (err) {
      console.warn('[api-doc] credentials provider failed:', err)
      return false
    }
    return this.#apply(map)
  }

  #descriptors() {
    return this.#schemes.flatMap((scheme) =>
      credentialFields(scheme).map((field) => ({
        name: scheme.name,
        type: scheme.type,
        field: field.name,
      })),
    )
  }

  #apply(map) {
    const { values, unknown, named } = expandCredentialMap(map, this.#schemes)
    for (const name of unknown) {
      console.warn(`[api-doc] host credentials: "${name}" names no credential of this spec`)
    }
    if (!named.length) return false
    const next = {}
    for (const [name, entry] of Object.entries(this.#values)) {
      const replaced = named.some(
        (scheme) => name === `auth.${scheme}` || name.startsWith(`auth.${scheme}.`),
      )
      if (!replaced) next[name] = entry
    }
    Object.assign(next, values)
    if (sameValues(this.#values, next)) return false
    this.#values = next
    this.dispatchEvent(new Event('change'))
    return true
  }
}

function sameValues(a, b) {
  const names = Object.keys(a)
  if (names.length !== Object.keys(b).length) return false
  return names.every((name) => a[name].value === b[name]?.value)
}
