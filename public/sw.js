// V3.6.1 — Service worker « réseau d'abord » pour les pages.
// Avant : stale-while-revalidate sur TOUTES les pages et tous les scripts, avec un cache « v1 »
// jamais renommé → un navigateur ayant déjà visité le site recevait l'ANCIENNE application
// (retest du 30 nov. 2026 : correctifs V3.5/V3.6 invisibles malgré un déploiement à jour).
// Règles :
//  - Pages HTML (navigations) : réseau d'abord, cache seulement hors ligne.
//  - /_next/static/* : fichiers à empreinte (immuables) → cache d'abord, sans risque.
//  - /api/* : réseau d'abord, cache seulement hors ligne (en magasin sans réseau).
//  - Changer CACHE_VERSION à chaque changement de stratégie purge tous les anciens caches.
const CACHE_VERSION = "circulaireqc-v4.4.0";
const STATIC_ASSETS = [
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/wasm/zxing_reader.wasm",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function networkFirst(request) {
  return fetch(request)
    .then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
      }
      return response;
    })
    .catch(() => caches.match(request).then((cached) => cached || Response.error()));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Fichiers Next.js à empreinte et moteur WASM auto-hébergé : immuables → cache d'abord.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/wasm/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Pages, API et tout le reste : réseau d'abord (jamais une ancienne version si le réseau répond).
  event.respondWith(networkFirst(request));
});
