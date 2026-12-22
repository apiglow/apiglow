import { resolveI18n } from './docs/pages.js'

const LEVELS = new Set(['info', 'success', 'warning', 'error'])

const DISMISSED_MAX = 50

function instant(raw, field, path, warnings) {
  if (raw === undefined || raw === null || raw === '') return null
  const ms = Date.parse(String(raw))
  if (Number.isNaN(ms)) {
    warnings.push(`${path}: unreadable ${field} "${raw}", ignored`)
    return null
  }
  return ms
}

export function normalizeAnnouncements(raw, warnings = []) {
  if (!Array.isArray(raw)) return []
  const entries = []
  const seen = new Set()
  raw.forEach((item, i) => {
    const path = `announcements[${i}]`
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      warnings.push(`${path}: dropped, not an object`)
      return
    }
    if (!resolveI18n(item.text, 'en')) {
      warnings.push(`${path}: dropped, "text" is required`)
      return
    }
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : null
    if (id && seen.has(id)) {
      warnings.push(`announcements: duplicate id "${id}" — both entries share one dismissal`)
    }
    if (id) seen.add(id)
    let level = 'info'
    if (item.level !== undefined) {
      if (LEVELS.has(item.level)) level = item.level
      else warnings.push(`${path}: unknown level "${item.level}", falling back to "info"`)
    }
    const startsAt = instant(item.startsAt, 'startsAt', path, warnings)
    const endsAt = instant(item.endsAt, 'endsAt', path, warnings)
    if (startsAt !== null && endsAt !== null && endsAt <= startsAt) {
      warnings.push(`${path}: endsAt is not after startsAt — this announcement can never show`)
    }
    entries.push({
      id,
      text: item.text,
      level,
      dismissible: item.dismissible !== false,
      startsAt,
      endsAt,
    })
  })
  return entries
}

export function manifestAnnouncements(data) {
  if (!Array.isArray(data?.announcements)) {
    throw new Error('announcements file has no "announcements" array')
  }
  return data.announcements
}

// The result is a stored dismissal key: changing this hash reopens every closed announcement.
function fingerprint(value) {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16)
}

export function announcementKey(entry) {
  return entry.id ?? `~${fingerprint(JSON.stringify(entry.text))}`
}

export function visibleAnnouncements(entries, { now = Date.now(), dismissed = [] } = {}) {
  const closed = new Set(dismissed)
  return entries.filter(
    (entry) =>
      (entry.startsAt === null || now >= entry.startsAt) &&
      (entry.endsAt === null || now < entry.endsAt) &&
      !(entry.dismissible && closed.has(announcementKey(entry))),
  )
}

export function rememberDismissed(dismissed, key) {
  const kept = (Array.isArray(dismissed) ? dismissed : []).filter((item) => item !== key)
  return [...kept, key].slice(-DISMISSED_MAX)
}
