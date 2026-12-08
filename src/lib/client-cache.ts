"use client";

/**
 * Cache des réponses côté appareil.
 *
 * - En mémoire : lecture immédiate (synchrone), 15 min par défaut.
 * - Audit déc. 2026 (PERF-3) : les réponses durables (circulaires, Aubaines, recherches, records,
 *   vedettes, favoris) sont AUSSI gardées dans IndexedDB. Après un rechargement, elles sont relues
 *   avant l'affichage : l'écran montre tout de suite les dernières données connues (même un peu
 *   vieilles, au plus 24 h), puis la mise à jour arrive en arrière-plan.
 * - Un échec ou un résultat incomplet (gardé moins de 5 min) n'est jamais écrit sur l'appareil.
 */

interface CacheEntry<T> {
  value: T;
  savedAt: number;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ENTRIES = 400;
/** Âge maximal d'une donnée affichée « en attendant la mise à jour ». */
export const MAX_STALE_MS = 24 * 60 * 60 * 1000;
/** En dessous de cette durée, l'entrée est un échec / un résultat partiel : jamais gardée sur l'appareil. */
const MIN_PERSIST_TTL_MS = 5 * 60 * 1000;
const PERSIST_PREFIXES = ["flyers:", "promos:", "search:", "records:", "deals:", "favs:"];
const MAX_PERSISTED = 150;

const DB_NAME = "circulaireqc-cache";
const DB_VERSION = 1;
const STORE = "entries";

const store = new Map<string, CacheEntry<unknown>>();

export function getClientCache<T>(key: string, now = Date.now()): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (now > entry.expiresAt) return undefined;
  return entry.value as T;
}

/**
 * Dernière valeur connue, même expirée (au plus `MAX_STALE_MS`) : à AFFICHER pendant qu'on
 * redemande la donnée fraîche, jamais à prendre pour une réponse à jour.
 */
export function getStaleClientCache<T>(key: string, now = Date.now()): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (now - entry.savedAt > MAX_STALE_MS) return undefined;
  // Un échec ou un résultat partiel (gardé < 5 min) n'est jamais réaffiché comme « dernier connu ».
  if (entry.expiresAt - entry.savedAt < MIN_PERSIST_TTL_MS) return undefined;
  return entry.value as T;
}

export function shouldPersistCacheKey(key: string, ttlMs: number): boolean {
  return ttlMs >= MIN_PERSIST_TTL_MS && PERSIST_PREFIXES.some((p) => key.startsWith(p));
}

export function setClientCache<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  // Keep memory bounded (LRU-like simple eviction when > 400 entries)
  if (!store.has(key) && store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  const now = Date.now();
  const entry: CacheEntry<T> = { value, savedAt: now, expiresAt: now + ttlMs };
  store.delete(key); // réinsertion = la plus récente
  store.set(key, entry);
  if (shouldPersistCacheKey(key, ttlMs)) void persistEntry(key, entry);
}

/* ------------------------------ IndexedDB ------------------------------ */

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function persistEntry<T>(key: string, entry: CacheEntry<T>): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ key, ...entry }, key);
  } catch {
    // Stockage plein ou refusé (navigation privée) : le cache en mémoire suffit.
  }
}

type PersistedRow = CacheEntry<unknown> & { key: string };

/** Choisit les lignes à recharger et celles à effacer (trop vieilles ou en trop). */
export function selectPersistedRows(
  rows: PersistedRow[],
  now = Date.now()
): { keep: PersistedRow[]; drop: string[] } {
  const fresh = rows
    .filter((r) => r && typeof r.key === "string" && now - r.savedAt <= MAX_STALE_MS)
    .sort((a, b) => b.savedAt - a.savedAt);
  const keep = fresh.slice(0, MAX_PERSISTED);
  const keepKeys = new Set(keep.map((r) => r.key));
  const drop = rows.filter((r) => r && !keepKeys.has(r.key)).map((r) => r.key);
  return { keep, drop };
}

let hydratePromise: Promise<void> | null = null;

/** Relit IndexedDB dans la mémoire (une seule fois par chargement de page). */
export function hydrateClientCache(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const db = await openDb();
    if (!db) return;
    const rows = await new Promise<PersistedRow[]>((resolve) => {
      try {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        req.onsuccess = () => resolve((req.result as PersistedRow[]) ?? []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
    const { keep, drop } = selectPersistedRows(rows);
    // Du plus vieux au plus récent : la mémoire garde l'ordre d'arrivée pour l'éviction.
    for (const r of [...keep].reverse()) {
      if (store.has(r.key)) continue; // déjà plus frais en mémoire
      store.set(r.key, { value: r.value, savedAt: r.savedAt, expiresAt: r.expiresAt });
    }
    if (drop.length) {
      try {
        const os = db.transaction(STORE, "readwrite").objectStore(STORE);
        for (const k of drop) os.delete(k);
      } catch {
        // ignore
      }
    }
  })();
  return hydratePromise;
}

/** Comme `hydrateClientCache`, mais n'attend jamais plus de `timeoutMs`. */
export function hydrateClientCacheWithin(timeoutMs = 600): Promise<void> {
  return Promise.race([
    hydrateClientCache().catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
