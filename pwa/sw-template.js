/* THE SYSTEM service worker.
 *
 * The build (vite.config.ts) puts two lines above this text:
 *   VERSION  - a code made from the contents of every built file
 *   PRECACHE - the list of every built file
 *
 * Rules:
 * - It only stores app files in Cache Storage. It NEVER touches IndexedDB,
 *   where all personal data lives.
 * - A new version waits. It only takes over when the page sends
 *   'SKIP_WAITING' (the user tapped RESTART), or after the app was fully
 *   closed and opened again.
 */

const CACHE_PREFIX = 'the-system-'
const CACHE_NAME = CACHE_PREFIX + VERSION
const SCOPE = self.registration.scope
const INDEX_URL = new URL('index.html', SCOPE).href

self.addEventListener('install', (event) => {
  // Download every file of this version. 'reload' skips the browser's own
  // HTTP cache so no stale file is stored. If any download fails, the install
  // fails and the old version keeps running. No skipWaiting here.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await cache.addAll(
        PRECACHE.map((path) => new Request(new URL(path, SCOPE).href, { cache: 'reload' })),
      )
    })(),
  )
})

self.addEventListener('activate', (event) => {
  // Remove older versions of THIS app only (other sites may share the origin).
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return

  if (request.mode === 'navigate') {
    // Any page address under the base gets the app's index.html.
    event.respondWith(fromCache(INDEX_URL, request, true))
    return
  }
  event.respondWith(fromCache(request, request, false))
})

async function fromCache(key, request, ignoreSearch) {
  const cache = await caches.open(CACHE_NAME)
  // ignoreVary: these are this app's own fixed files. A server "Vary" header
  // (e.g. Vary: Origin) must never make a stored file look missing.
  const hit = await cache.match(key, { ignoreSearch, ignoreVary: true })
  if (hit) return hit
  return fetch(request)
}
