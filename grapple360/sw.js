// Service worker Grapple360: офлайн-режим.
// Стратегія: оболонка — кеш одразу; решта статики (JS/CSS/дані) — stale-while-revalidate.
const VERSION = 'g360-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './assets/favicon.svg',
  './css/tokens.css', './css/base.css', './css/components.css',
  './js/main.js', './js/routes.js',
  './js/core/dom.js', './js/core/store.js', './js/core/router.js', './js/core/events.js',
  './js/vendor/three/three.module.js', './js/vendor/three/addons/controls/OrbitControls.js',
  './js/engine/index.js', './js/engine/stage.js', './js/engine/player.js', './js/engine/solver.js',
  './js/engine/figure.js', './js/engine/constants.js', './js/engine/mirror.js', './js/engine/thumbs.js',
  './js/data/index.js', './js/data/meta.js', './js/data/positions.js', './js/data/techniques/index.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      const network = fetch(req).then((res) => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (cached) { network.catch(() => {}); return cached; }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }),
  );
});
