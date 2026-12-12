'use strict';

/*
 * Service worker de KooNES.
 *
 * - Guarda el shell de la aplicación y el núcleo WASM para abrir la app sin red.
 * - La colección de juegos NO se guarda aquí: app.js la persiste en IndexedDB
 *   (offline.js) para poder extraer los ROMs bajo demanda.
 * - El proxy /api/collection se deja pasar a la red; si no hay conexión, la app
 *   usa la copia guardada.
 *
 * Estrategia:
 * - Navegación y archivos propios de la app: red primero, caché de respaldo.
 *   Así una actualización se ve al recargar sin esperar a un nuevo service worker.
 * - Núcleo WASM, fuente e iconos: caché primero (son grandes y estables), con
 *   actualización en segundo plano si hay red.
 *
 * Si cambias los archivos precacheados y quieres invalidar todo de golpe, sube
 * CACHE_NAME.
 */

const CACHE_NAME = 'koones-shell-v8';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './library.js',
  './offline.js',
  './manifest.webmanifest',
  './assets/favicon.svg',
  './assets/space-grotesk-latin.woff2',
  './vendor/nes/fceumm.js',
  './vendor/nes/fceumm.wasm',
  './vendor/nes/audio-worklet.js',
];

const NETWORK_FIRST = new Set([
  'index.html',
  'styles.css',
  'app.js',
  'library.js',
  'offline.js',
  'manifest.webmanifest',
]);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      // Only purge this app's own caches: KooNES shares an origin with the hub,
      // whose service worker keeps its own cache.
      keys
        .filter((key) => key.startsWith('koones-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // La descarga de archive.org se gestiona desde la app y se guarda en
  // IndexedDB; no la cacheamos aquí para no duplicar 16 MB.
  if (url.pathname.endsWith('/api/collection')) return;

  const lastSegment = url.pathname.split('/').pop();
  const networkFirst = request.mode === 'navigate' || NETWORK_FIRST.has(lastSegment);

  if (networkFirst) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, response.clone());
        }
        return response;
      } catch {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = await caches.match('./index.html', { ignoreSearch: true });
          if (fallback) return fallback;
        }
        return new Response('', { status: 504, statusText: 'Sin conexión' });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      }
      return response;
    } catch {
      return new Response('', { status: 504, statusText: 'Sin conexión' });
    }
  })());
});
