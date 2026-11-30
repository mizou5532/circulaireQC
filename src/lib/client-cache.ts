"use client";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const store = new Map<string, CacheEntry<unknown>>();

export function getClientCache<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function setClientCache<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
  // Keep memory bounded (LRU-like simple eviction when > 400 entries)
  if (store.size > 400) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}
