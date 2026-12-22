import { readSpecPref, removeSpecPref, writeSpecPref } from '../storage/prefs.js'
import { applyOverlay, OVERLAY_VERSION } from './overlay.js'

export const USER_OVERLAY_KEY = 'user-overlay'

const USER_OVERLAY_SEED_KEY = 'user-overlay-seed'

export const USER_OVERLAY_MAX_BYTES = 64 * 1024

const TEXT_ENCODER = new TextEncoder()
function overlayBytes(serialized) {
  return TEXT_ENCODER.encode(serialized).length
}

export const USER_OVERLAY_INVALID_JSON = 'user-overlay-invalid-json'
export const USER_OVERLAY_NOT_OVERLAY = 'user-overlay-not-overlay'
export const USER_OVERLAY_TOO_LARGE = 'user-overlay-too-large'

export const USER_OVERLAY_SKELETON = `{
  "overlay": "${OVERLAY_VERSION}",
  "info": {
    "title": "Local fixes",
    "description": "Why this overlay exists."
  },
  "actions": [],
  "x-example-action": {
    "target": "$.paths['/pets'].get.parameters[?@.name == 'limit'].schema",
    "update": { "type": "integer" }
  }
}
`

export function userOverlayFilename(specId) {
  return specId ? `overlay-${specId}.json` : 'overlay.json'
}

export function readUserOverlay() {
  const stored = readSpecPref(USER_OVERLAY_KEY, null)
  return isPlainObject(stored) ? stored : null
}

export function formatUserOverlay(document) {
  return `${JSON.stringify(document, null, 2)}\n`
}

export function parseUserOverlay(text) {
  let document
  try {
    document = JSON.parse(text)
  } catch {
    return { ok: false, code: USER_OVERLAY_INVALID_JSON }
  }
  if (!isOverlayDocument(document)) return { ok: false, code: USER_OVERLAY_NOT_OVERLAY }
  return { ok: true, document }
}

function isOverlayDocument(document) {
  if (!isPlainObject(document)) return false
  return typeof document.overlay === 'string' || Array.isArray(document.actions)
}

export function saveUserOverlay(text) {
  const parsed = parseUserOverlay(text)
  if (!parsed.ok) return parsed
  const bytes = overlayBytes(JSON.stringify(parsed.document))
  if (bytes > USER_OVERLAY_MAX_BYTES) return { ok: false, code: USER_OVERLAY_TOO_LARGE, bytes }
  writeSpecPref(USER_OVERLAY_KEY, parsed.document)
  return { ok: true, document: parsed.document, bytes }
}

export function clearUserOverlay() {
  // The seed key stays: without it, the next load would put the removed overlay back.
  removeSpecPref(USER_OVERLAY_KEY)
}

// FNV-1a, not the hash of `diff.js`: any change to this one would re-seed every browser and
// overwrite local edits.
function fingerprintOf(serialized) {
  let hash = 0x811c9dc5
  for (let i = 0; i < serialized.length; i++) {
    hash ^= serialized.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16)
}

export function seedUserOverlay(document) {
  if (!isOverlayDocument(document)) return { ok: false, code: USER_OVERLAY_NOT_OVERLAY }
  const serialized = JSON.stringify(document)
  const fingerprint = fingerprintOf(serialized)
  if (readSpecPref(USER_OVERLAY_SEED_KEY, null) === fingerprint) return { ok: true }
  if (overlayBytes(serialized) > USER_OVERLAY_MAX_BYTES) {
    return { ok: false, code: USER_OVERLAY_TOO_LARGE }
  }
  writeSpecPref(USER_OVERLAY_KEY, document)
  writeSpecPref(USER_OVERLAY_SEED_KEY, fingerprint)
  return { ok: true }
}

export function userOverlayOrigin() {
  const stored = readUserOverlay()
  if (!stored) return null
  const seed = readSpecPref(USER_OVERLAY_SEED_KEY, null)
  return seed && seed === fingerprintOf(JSON.stringify(stored)) ? 'host' : 'user'
}

export function checkUserOverlay(text, source) {
  const parsed = parseUserOverlay(text)
  if (!parsed.ok) return parsed
  const { warnings, documentWarnings, actions, trace } = applyOverlay(source, parsed.document)
  return { ok: true, warnings, documentWarnings, actions, trace }
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
