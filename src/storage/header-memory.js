import { readSpecPref, writeSpecPref } from './prefs.js'

const HEADER_MEMORY_KEY = 'tryit.headers'
const MAX_HEADERS = 50
const MAX_VALUE_LENGTH = 8 * 1024

export function readHeaderMemory() {
  const stored = readSpecPref(HEADER_MEMORY_KEY, {})
  return stored && typeof stored === 'object' ? stored : {}
}

export function rememberHeader(name, value) {
  if (!name) return
  const memory = readHeaderMemory()
  const key = name.toLowerCase()
  if (value === '' || value === undefined) {
    delete memory[key]
  } else {
    if (String(value).length > MAX_VALUE_LENGTH) return
    memory[key] = { name, value }
    const keys = Object.keys(memory)
    // Without this guard, a negative count makes `slice` return names to evict while under the
    // cap.
    if (keys.length > MAX_HEADERS) {
      for (const oldest of keys.slice(0, keys.length - MAX_HEADERS)) delete memory[oldest]
    }
  }
  writeSpecPref(HEADER_MEMORY_KEY, memory)
}
