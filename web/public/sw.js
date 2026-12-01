const PREFIX = 'party-trick-'
const CACHE = `${PREFIX}v2`
const SHELL = ['./', './manifest.webmanifest', './favicon.svg', './icon-192.png', './icon-512.png']
const scope = new URL(self.registration.scope)

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

const store = (key, response) => {
  if (response.ok) {
    const copy = response.clone()
    caches.open(CACHE).then((cache) => cache.put(key, copy))
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== scope.origin || url.pathname.endsWith('/healthz')) return

  if (url.pathname.startsWith(`${scope.pathname}assets/`)) {
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request).then((response) => store(request, response))))
    return
  }

  const key = request.mode === 'navigate' ? scope.href : request
  event.respondWith(
    fetch(request)
      .then((response) => store(key, response))
      .catch(() => caches.match(key).then((cached) => cached ?? Response.error())),
  )
})
