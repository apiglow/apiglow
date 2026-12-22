import { docsPageSourceLabel, loadDocsPageSource } from '../components/docs-source.js'
import { manifestPages } from '../docs/pages.js'

async function loadManifest(url) {
  const base = new URL(url, window.location.href).href
  const response = await fetch(base)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return manifestPages(await response.json(), base)
}

export async function loadDocsSources({ root, spec }) {
  if (typeof root !== 'string' && typeof spec !== 'string') return null
  let error = null
  const resolve = async (value, label) => {
    if (typeof value !== 'string') return Array.isArray(value) ? value : []
    try {
      return await loadManifest(value)
    } catch (err) {
      console.error(`[api-doc] docsPages manifest (${label}) failed:`, value, err)
      error ??= value
      return []
    }
  }
  const [rootPages, specPages] = await Promise.all([resolve(root, 'root'), resolve(spec, 'spec')])
  return { root: rootPages, spec: specPages, error }
}

export async function loadDocsPageTexts(pages) {
  const loaded = await Promise.all(
    pages.map(async (page) => {
      try {
        return { page, ...(await loadDocsPageSource(page)) }
      } catch (err) {
        console.error('[api-doc] docs page skipped:', docsPageSourceLabel(page), err)
        return null
      }
    }),
  )
  return loaded.filter(Boolean)
}
