import { clearSchemaSnapshots, countSchemaSnapshots } from './schema-snapshot.js'

const PREF_PREFIX = 'apidoc:'

export const OAUTH_PENDING_KEY = 'apidoc.oauth.pending'

const GROUP_OF_BASE_KEY = {
  environments: 'environments',
  'environment.selected': 'environments',
  'tryit.headers': 'headers',
}

const DEFAULT_GROUP = 'preferences'

const PREF_GROUPS = ['environments', 'headers', 'preferences']

export function baseKeyOf(fullKey) {
  const segments = String(fullKey).slice(PREF_PREFIX.length).split(':')
  return segments[segments.length - 1]
}

export function groupOfKey(fullKey) {
  return GROUP_OF_BASE_KEY[baseKeyOf(fullKey)] ?? DEFAULT_GROUP
}

function parsed(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function inspectPrefEntries(entries) {
  const groups = Object.fromEntries(PREF_GROUPS.map((name) => [name, { keys: [], count: 0 }]))
  for (const [key, raw] of entries) {
    const group = groups[groupOfKey(key)]
    group.keys.push(key)
    const base = baseKeyOf(key)
    if (base === 'environments') {
      const list = parsed(raw)
      group.count += Array.isArray(list) ? list.length : 0
    } else if (base === 'tryit.headers') {
      const memory = parsed(raw)
      group.count += memory && typeof memory === 'object' ? Object.keys(memory).length : 0
    } else if (base !== 'environment.selected') {
      group.count += 1
    }
  }
  return groups
}

export function readOwnedEntries() {
  const out = []
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(PREF_PREFIX)) out.push([key, window.localStorage.getItem(key)])
    }
  } catch {
    // Storage unavailable (private mode): nothing to list.
  }
  return out
}

function removeKeys(keys) {
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Storage unavailable: nothing to remove.
    }
  }
}

function prefGroupOps(group) {
  return {
    count: async () => inspectPrefEntries(readOwnedEntries())[group].count,
    clear: async () => removeKeys(inspectPrefEntries(readOwnedEntries())[group].keys),
  }
}

export function storageInventory({ history, scenarios }) {
  return [
    {
      id: 'history',
      reload: false,
      count: () => history.count(),
      clear: () => history.clear(),
    },
    {
      id: 'scenarios',
      reload: false,
      count: () => scenarios.count(),
      clear: () => scenarios.clear(),
    },
    {
      id: 'snapshots',
      reload: false,
      count: () => countSchemaSnapshots(),
      clear: () => clearSchemaSnapshots(),
    },
    { id: 'environments', reload: true, ...prefGroupOps('environments') },
    { id: 'headers', reload: true, ...prefGroupOps('headers') },
    { id: 'preferences', reload: true, ...prefGroupOps('preferences') },
  ]
}

export async function eraseEverything(inventory) {
  const failed = []
  await Promise.all(
    inventory.map(async (row) => {
      try {
        await row.clear()
      } catch (err) {
        console.error('[api-doc] reset failed for', row.id, err)
        failed.push(row.id)
      }
    }),
  )
  try {
    window.sessionStorage.removeItem(OAUTH_PENDING_KEY)
  } catch {
    // Storage unavailable: nothing to remove.
  }
  return failed
}
