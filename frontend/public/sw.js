const SHELL_CACHE = 'vibemacros-shell-v1'
const STATIC_CACHE = 'vibemacros-static-v1'
const SHELL_URLS = ['/', '/dashboard', '/login', '/manifest.json']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  const KEEP = [SHELL_CACHE, STATIC_CACHE]
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)

  // Never intercept PocketBase API calls or cross-origin requests
  if (url.pathname.startsWith('/api/') || url.origin !== self.location.origin) {
    return
  }

  // Cache-first for hashed Next.js static bundles (immutable content)
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(event.request).then((hit) => {
        if (hit) return hit
        return fetch(event.request).then((res) => {
          if (res.ok) {
            caches.open(STATIC_CACHE).then((c) => c.put(event.request, res.clone()))
          }
          return res
        })
      })
    )
    return
  }

  // Network-first for navigation — fall back to cached shell on offline
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            caches.open(SHELL_CACHE).then((c) => c.put(event.request, res.clone()))
          }
          return res
        })
        .catch(() =>
          caches.match(event.request).then((cached) => cached ?? caches.match('/'))
        )
    )
  }
})
