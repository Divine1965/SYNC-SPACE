const CACHE_NAME = 'syncspace-shell-v1';
const APP_SHELL = '/index.html';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch(APP_SHELL, { cache: 'reload' });
    if (!response.ok) {
      throw new Error(`Could not cache the SyncSpace app shell (${response.status}).`);
    }
    const html = await response.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)]
      .map((match) => match[1])
      .filter((asset) => asset.startsWith('/'));
    const cache = await caches.open(CACHE_NAME);
    await cache.put(APP_SHELL, response.clone());
    await cache.put('/', response.clone());
    await Promise.all([...assets, '/manifest.webmanifest', '/syncspace-icon.svg'].map(async (asset) => {
      const assetResponse = await fetch(asset);
      if (!assetResponse.ok) {
        throw new Error(`Could not cache an application resource (${assetResponse.status}).`);
      }
      await cache.put(asset, assetResponse);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('syncspace-shell-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(APP_SHELL, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(APP_SHELL)) || Response.error();
      }
    })());
    return;
  }

  if (/\.(?:js|css|svg|png|webmanifest|woff2?)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) {
        return cached;
      }
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    })());
  }
});
