// V3.6.1 — Service worker « réseau d'abord » pour les pages.
// Avant : stale-while-revalidate sur TOUTES les pages et tous les scripts, avec un cache « v1 »
// jamais renommé → un navigateur ayant déjà visité le site recevait l'ANCIENNE application
// (retest du 30 nov. 2026 : correctifs V3.5/V3.6 invisibles malgré un déploiement à jour).
// Règles :
//  - Pages HTML (navigations) : réseau d'abord, cache seulement hors ligne.
//  - /_next/static/* : fichiers à empreinte (immuables) → cache d'abord, sans risque.
//  - Audit déc. 2026 (PERF-2) : /api/flyers, /api/promos, /api/search, /api/records, /api/deals :
//    une réponse de moins de 60 s est servie tout de suite et rafraîchie en arrière-plan ; plus
//    vieille, réseau d'abord (le cache ne sert alors que hors ligne). Jamais avec « refresh=1 »,
//    jamais un résultat incomplet (« complete: false ») ni une erreur.
//  - Audit déc. 2026 (PERF-2) : images des circulaires (CDN Flipp, sans consigne de cache) →
//    cache d'abord, 400 images au plus, dans un cache à part qui survit aux mises à jour.
//  - Autres /api/* : réseau d'abord, cache seulement hors ligne (en magasin sans réseau).
//  - Changer CACHE_VERSION à chaque changement de stratégie purge tous les anciens caches
//    (sauf celui des images, qui ne dépend pas de la version de l'appli).
const CACHE_VERSION = "circulaireqc-v4.5.0";
const IMAGE_CACHE = "circulaireqc-img-v1";
const IMAGE_MAX = 400;
const API_FRESH_MS = 60 * 1000;
const SWR_API_PATHS = ["/api/flyers", "/api/promos", "/api/search", "/api/records", "/api/deals"];
const FLIPP_IMAGE_HOST = /(^|\.)(wishabi\.(net|com)|flipp\.com)$/;
const STATIC_ASSETS = [
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/wasm/zxing_reader.wasm",
];

/** Quelle stratégie pour cette requête GET ? (fonction pure, testée) */
function classifyRequest(url, destination, selfOrigin) {
  if (url.origin !== selfOrigin) {
    if (destination === "image" && FLIPP_IMAGE_HOST.test(url.hostname)) return "flipp-image";
    return "bypass";
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/wasm/")) return "immutable";
  if (SWR_API_PATHS.includes(url.pathname) && url.searchParams.get("refresh") !== "1") return "api-swr";
  return "network-first";
}

/** Une réponse d'API peut-elle être resservie pendant 60 s ? (fonction pure, testée) */
function isReusableApiBody(text) {
  return !/"complete"\s*:\s*false/.test(text);
}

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
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_VERSION && k !== IMAGE_CACHE).map((k) => caches.delete(k))
        )
      )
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
    .catch(() =>
      caches
        .match(request)
        // Hors ligne, une page de l'appli (« /?tab=comparer&q=… ») retombe sur la page gardée :
        // l'appli lit ensuite l'onglet dans l'adresse et ses données sur l'appareil.
        .then((cached) => cached || (request.mode === "navigate" ? caches.match(request, { ignoreSearch: true }) : null))
        .then((cached) => cached || Response.error())
    );
}

function cacheFirstImmutable(request) {
  return caches.match(request).then(
    (cached) =>
      cached ||
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
  );
}

async function storeApiResponse(cache, request, response) {
  const text = await response.text();
  if (!isReusableApiBody(text)) return cache.delete(request);
  const headers = new Headers(response.headers);
  headers.set("x-qc-cached-at", String(Date.now()));
  return cache.put(request, new Response(text, { status: response.status, statusText: response.statusText, headers }));
}

async function apiStaleWhileRevalidate(event, request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request);
  const cachedAt = cached ? Number(cached.headers.get("x-qc-cached-at") || 0) : 0;
  const network = fetch(request);
  // La copie est enregistrée à côté : la page reçoit la réponse sans attendre l'écriture.
  event.waitUntil(
    network
      .then((response) => (response.ok ? storeApiResponse(cache, request, response.clone()) : null))
      .catch(() => {})
  );
  if (cached && Date.now() - cachedAt < API_FRESH_MS) return cached;
  return network.catch(() => cached || Response.error());
}

let imagePutsSinceTrim = 0;
async function trimImageCache(cache) {
  imagePutsSinceTrim += 1;
  if (imagePutsSinceTrim < 25) return;
  imagePutsSinceTrim = 0;
  const keys = await cache.keys();
  const excess = keys.length - IMAGE_MAX;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

async function flippImageCacheFirst(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  try {
    // Le CDN de Flipp permet CORS : une réponse lisible (non opaque) ne gonfle pas le quota.
    const response = await fetch(request.url, { mode: "cors", credentials: "omit" });
    if (response.ok) {
      cache
        .put(request.url, response.clone())
        .then(() => trimImageCache(cache))
        .catch(() => {});
    }
    return response;
  } catch {
    return fetch(request); // sans CORS : réponse opaque, jamais gardée
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const kind = classifyRequest(url, request.destination, self.location.origin);
  if (kind === "bypass") return;
  if (kind === "flipp-image") return event.respondWith(flippImageCacheFirst(request));
  if (kind === "immutable") return event.respondWith(cacheFirstImmutable(request));
  if (kind === "api-swr") return event.respondWith(apiStaleWhileRevalidate(event, request));
  // Pages, autres API et tout le reste : réseau d'abord (jamais une ancienne version si le réseau répond).
  event.respondWith(networkFirst(request));
});
