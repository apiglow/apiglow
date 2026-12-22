;(() => {
  const RELOAD_FLAG = 'apidoc:demo-sw-reloaded'
  const CLAIM_TIMEOUT_MS = 500
  const publish = (value) => {
    document.documentElement.dataset.mockApi = value
  }

  if (!('serviceWorker' in navigator)) {
    publish('unavailable')
    return
  }
  publish('pending')

  navigator.serviceWorker
    .register('/demo/mock-sw.js', { scope: '/' })
    .then(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
          setTimeout(resolve, CLAIM_TIMEOUT_MS)
        })
      }
      if (navigator.serviceWorker.controller) {
        sessionStorage.removeItem(RELOAD_FLAG)
        publish('ready')
        return
      }
      if (sessionStorage.getItem(RELOAD_FLAG)) {
        publish('unavailable')
        return
      }
      sessionStorage.setItem(RELOAD_FLAG, '1')
      location.reload()
    })
    .catch((error) => {
      publish('unavailable')
      console.error('[demo] mock API service worker not registered:', error)
    })
})()
