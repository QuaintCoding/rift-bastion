const CACHE_NAME = 'rift-bastion-v12'
const PRECACHE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/assets/bg-title.jpg',
  '/assets/map-alpha.jpg',
  '/assets/map-obsidian.jpg',
  '/assets/map-crimson.jpg',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/prop-core.png',
  '/assets/prop-rift.png',
  '/assets/tower-pulse_cannon.png',
  '/assets/tower-railgun.png',
  '/assets/tower-cryo_emitter.png',
  '/assets/tower-plasma_mortar.png',
  '/assets/tower-arc_tesla.png',
  '/assets/tower-orbital_beacon.png',
  '/assets/enemy-drone.png',
  '/assets/enemy-runner.png',
  '/assets/enemy-juggernaut.png',
  '/assets/enemy-elite.png',
  '/assets/enemy-rift_colossus.png',
]

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const urls = new Set(PRECACHE)
    try {
      const index = await fetch('/index.html', { cache: 'reload' })
      if (index.ok) {
        const html = await index.clone().text()
        for (const match of html.matchAll(/["'](\/assets\/[^"'\s>]+\.(?:js|css))["']/g)) {
          urls.add(match[1])
        }
        // Keep the offline HTML paired with the exact bundles it references.
        await cache.put('/index.html', index)
        urls.delete('/index.html')
      }
    } catch {
      // The static precache still gets a chance to fetch the shell.
    }
    await Promise.allSettled([...urls].map(url => cache.add(url)))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter(name => name.startsWith('rift-bastion-v') && name !== CACHE_NAME)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

async function serveAsset(event) {
  const { request } = event
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  if (cached) return cached

  const response = await fetch(request)
  if (response.ok && response.status !== 206) {
    // A failed cache write should still let the network response through.
    event.waitUntil(cache.put(request, response.clone()).catch(() => {}))
  }
  return response
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')))
  } else if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(serveAsset(event))
  }
})
