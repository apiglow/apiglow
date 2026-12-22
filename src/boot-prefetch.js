function startPrefetch() {
  try {
    const raw = document.getElementById('api-doc-config')?.textContent
    if (!raw) return null
    const config = JSON.parse(raw)
    if (config?.specs !== undefined) return null
    const url = config?.openapi?.url
    if (typeof url !== 'string' || !url.trim()) return null
    const response = fetch(url)
    const body = response.then((r) => (r.ok ? r.text() : null)).catch(() => null)
    return { url, response, body }
  } catch {
    return null
  }
}

export const prefetchedSchema = startPrefetch()
