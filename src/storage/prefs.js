const PREFIX = 'apidoc:'

export function readPref(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writePref(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage unavailable or full: the preference is not persisted.
  }
}

function removePref(key) {
  try {
    window.localStorage.removeItem(PREFIX + key)
  } catch {
    // Storage unavailable: nothing to remove.
  }
}

let specScope = ''

export function setSpecScope(specId) {
  specScope = specId ? `${specId}:` : ''
}

export function readSpecPref(key, fallback = null) {
  return readPref(specScope + key, fallback)
}

export function writeSpecPref(key, value) {
  writePref(specScope + key, value)
}

export function removeSpecPref(key) {
  removePref(specScope + key)
}
