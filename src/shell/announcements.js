import { manifestAnnouncements } from '../announcements.js'

async function loadFile(url) {
  const response = await fetch(new URL(url, window.location.href).href)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return manifestAnnouncements(await response.json())
}

export async function loadAnnouncementSources({ root, spec }) {
  if (typeof root !== 'string' && typeof spec !== 'string') return null
  const resolve = async (value, label) => {
    if (typeof value !== 'string') return Array.isArray(value) ? value : []
    try {
      return await loadFile(value)
    } catch (err) {
      console.error(`[api-doc] announcements (${label}) failed:`, value, err)
      return []
    }
  }
  const [rootEntries, specEntries] = await Promise.all([
    resolve(root, 'root'),
    resolve(spec, 'spec'),
  ])
  return { root: rootEntries, spec: specEntries }
}
