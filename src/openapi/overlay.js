// json-p3 has no `exports` map and its `browser` field is an IIFE without exports: the ESM file
// must be named.
import { JSONPathEnvironment } from 'json-p3/dist/json-p3.esm.js'

export const OVERLAY_VERSION = '1.1'
const ACCEPTED_VERSIONS = ['1.0', OVERLAY_VERSION]
const OVERLAY_VERSION_RE = new RegExp(
  `^(${ACCEPTED_VERSIONS.map((version) => version.replace('.', '\\.')).join('|')})(\\.|$)`,
)

// `MAX_QUERY_DEPTH` replaces json-p3's default of 50, too low for real schemas.
const MAX_MATCHES = 5000
const MAX_QUERY_DEPTH = 500
const MAX_MERGE_DEPTH = 32

export function applyOverlays(doc, overlays = []) {
  let document = doc
  const warnings = []
  const infos = []
  let actions = 0
  let count = 0
  ;(overlays ?? []).forEach((overlay, index) => {
    const result = applyOverlay(document, overlay)
    for (const warning of result.warnings) warnings.push({ ...warning, overlay: index + 1 })
    if (result.info) infos.push({ overlay: index + 1, ...result.info })
    document = result.document
    actions += result.actions
    count += 1
  })
  return { document, warnings, actions, count, infos }
}

export function applyOverlay(doc, overlay) {
  const warnings = []
  const unapplied = (info) => ({
    document: doc,
    warnings,
    documentWarnings: warnings.slice(),
    actions: 0,
    info,
    trace: [],
  })
  if (!isPlainObject(overlay)) {
    warnings.push({ code: 'overlay-invalid' })
    return unapplied(null)
  }
  const info = overlayInfo(overlay)
  const version = trimmed(overlay.overlay)
  if (!OVERLAY_VERSION_RE.test(version)) {
    warnings.push({ code: 'overlay-version-unknown', version: version || '—' })
  }
  const declared = Array.isArray(overlay.actions) ? overlay.actions : []
  if (!declared.length) {
    warnings.push({ code: 'overlay-no-actions' })
    return unapplied(info)
  }
  const documentWarnings = warnings.slice()
  const document = structuredClone(doc)
  let actions = 0
  const trace = []
  for (const action of declared) {
    const before = warnings.length
    const { applied, matches } = applyAction(document, action, warnings)
    if (applied) actions += 1
    trace.push({
      target: trimmed(action?.target),
      matches,
      applied,
      warnings: warnings.slice(before),
    })
  }
  return { document, warnings, documentWarnings, actions, info, trace }
}

function overlayInfo(overlay) {
  const description = trimmed(overlay.info?.description)
  return description ? { title: trimmed(overlay.info?.title), description } : null
}

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function applyAction(document, action, warnings) {
  const target = trimmed(action?.target)
  if (!target) {
    warnings.push({ code: 'overlay-target-missing' })
    return REJECTED
  }
  // Per the spec, `update` and `copy` each have no impact when the other is set: an action with
  // both does nothing.
  const remove = action.remove === true
  const hasUpdate = !remove && 'update' in action
  const hasCopy = !remove && 'copy' in action
  if (hasUpdate && hasCopy) {
    warnings.push({ code: 'overlay-action-ambiguous', target })
    return REJECTED
  }
  if (!remove && !hasUpdate && !hasCopy) {
    warnings.push({ code: 'overlay-update-missing', target })
    return REJECTED
  }

  const query = parseTarget(target)
  if (!query) {
    warnings.push({ code: 'overlay-target-unsupported', target })
    return REJECTED
  }
  const { matches, truncated } = resolveTarget(document, query)
  const count = matches.length
  if (truncated) warnings.push({ code: 'overlay-target-truncated', target })
  if (!count) {
    warnings.push({ code: 'overlay-target-empty', target })
    return { applied: false, matches: 0 }
  }
  let applied
  if (remove) applied = removeMatches(matches, target, warnings)
  else if (hasCopy) applied = copyMatches(document, matches, action.copy, target, warnings)
  else applied = updateMatches(matches, action.update, target, warnings)
  return { applied, matches: count }
}

const REJECTED = Object.freeze({ applied: false, matches: null })

function removeMatches(matches, target, warnings) {
  let done = false
  for (const match of matches) {
    if (!match.parent) {
      warnings.push({ code: 'overlay-remove-root' })
      continue
    }
    if (Array.isArray(match.parent)) {
      // Looked up again: earlier removals in the same array have shifted the resolved index.
      const index = match.parent.indexOf(match.value)
      if (index < 0) continue
      match.parent.splice(index, 1)
    } else {
      delete match.parent[match.key]
    }
    done = true
  }
  if (!done) warnings.push({ code: 'overlay-remove-failed', target })
  return done
}

function updateMatches(matches, update, target, warnings) {
  let done = false
  for (const match of matches) {
    if (mergeInto(match, update, target, warnings)) done = true
  }
  return done
}

function copyMatches(document, matches, source, target, warnings) {
  const expression = trimmed(source)
  const query = expression ? parseTarget(expression) : null
  if (!query) {
    warnings.push({ code: 'overlay-copy-unsupported', copy: expression || '—' })
    return false
  }
  const found = resolveTarget(document, query).matches
  if (!found.length) {
    warnings.push({ code: 'overlay-copy-empty', copy: expression })
    return false
  }
  if (found.length > 1) {
    warnings.push({ code: 'overlay-copy-ambiguous', copy: expression, count: found.length })
    return false
  }
  // Cloned before merging: the source may contain the target, or the reverse.
  const value = structuredClone(found[0].value)
  return updateMatches(matches, value, target, warnings)
}

function mergeInto(match, update, target, warnings) {
  if (Array.isArray(match.value)) {
    if (Array.isArray(update)) match.value.push(...structuredClone(update))
    else match.value.push(structuredClone(update))
    return true
  }
  if (isPlainObject(match.value) && isPlainObject(update)) {
    deepMerge(match.value, update, 0)
    return true
  }
  if (!isPlainObject(match.value) && isPrimitive(update) && match.parent) {
    match.parent[match.key] = update
    return true
  }
  warnings.push({ code: 'overlay-update-mismatch', target })
  return false
}

function deepMerge(target, update, depth) {
  if (depth > MAX_MERGE_DEPTH) return
  for (const [key, value] of Object.entries(update)) {
    if (isPlainObject(value) && isPlainObject(target[key])) deepMerge(target[key], value, depth + 1)
    else if (Array.isArray(value) && Array.isArray(target[key]))
      target[key].push(...structuredClone(value))
    else target[key] = structuredClone(value)
  }
}

const JSONPATH = new JSONPathEnvironment({ maxRecursionDepth: MAX_QUERY_DEPTH })

function parseTarget(expression) {
  try {
    return JSONPATH.compile(String(expression))
  } catch (err) {
    console.error('[api-doc] overlay target rejected:', expression, err)
    return null
  }
}

function resolveTarget(root, query) {
  const matches = []
  let truncated = false
  try {
    for (const node of query.lazyQuery(root)) {
      if (matches.length >= MAX_MATCHES) {
        truncated = true
        break
      }
      matches.push(toMatch(root, node.location))
    }
  } catch (err) {
    console.error('[api-doc] overlay target resolution stopped:', err)
    truncated = true
  }
  return { matches, truncated }
}

function toMatch(root, location) {
  if (!location.length) return { parent: null, key: null, value: root }
  let parent = root
  for (let i = 0; i < location.length - 1; i += 1) parent = parent[location[i]]
  const key = location[location.length - 1]
  return { parent, key, value: parent[key] }
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isPrimitive(value) {
  return value === null || typeof value !== 'object'
}
