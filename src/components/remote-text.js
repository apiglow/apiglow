const cache = new Map()

export function fetchTextCached(url) {
  if (!cache.has(url)) {
    const promise = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.text()
    })
    promise.catch(() => cache.delete(url))
    cache.set(url, promise)
  }
  return cache.get(url)
}
