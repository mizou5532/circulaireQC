// Audit déc. 2026 (PERF-3) — cache gardé sur l'appareil : quoi garder, quoi réafficher.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_STALE_MS,
  getClientCache,
  getStaleClientCache,
  selectPersistedRows,
  setClientCache,
  shouldPersistCacheKey,
} from "../client-cache";

test("seules les réponses durables des écrans principaux sont gardées sur l'appareil", () => {
  assert.equal(shouldPersistCacheKey("promos:v43:H2X1Y4:", 15 * 60_000), true);
  assert.equal(shouldPersistCacheKey("flyers:H2X1Y4", 15 * 60_000), true);
  assert.equal(shouldPersistCacheKey("search:v3:beurre:H2X1Y4", 15 * 60_000), true);
  // Échec / résultat partiel gardé 1 minute : jamais sur l'appareil.
  assert.equal(shouldPersistCacheKey("promos:v43:H2X1Y4:", 60_000), false);
  // Clés non listées (détail d'un circulaire, analyses) : mémoire seulement.
  assert.equal(shouldPersistCacheKey("flyer_detail:1:H2X1Y4", 15 * 60_000), false);
});

test("une donnée expirée n'est plus « fraîche » mais reste affichable en attendant", () => {
  setClientCache("search:v3:test-stale:H2X1Y4", { items: [1] }, 15 * 60_000);
  const later = Date.now() + 20 * 60_000;
  assert.equal(getClientCache("search:v3:test-stale:H2X1Y4", later), undefined);
  assert.deepEqual(getStaleClientCache("search:v3:test-stale:H2X1Y4", later), { items: [1] });
  // Au-delà de 24 h : plus rien.
  assert.equal(getStaleClientCache("search:v3:test-stale:H2X1Y4", Date.now() + MAX_STALE_MS + 1), undefined);
});

test("un échec gardé 1 minute n'est jamais réaffiché comme dernier résultat connu", () => {
  setClientCache("favs:v42:test-fail", { a: [] }, 60_000);
  assert.deepEqual(getClientCache("favs:v42:test-fail"), { a: [] });
  assert.equal(getStaleClientCache("favs:v42:test-fail", Date.now() + 2 * 60_000), undefined);
});

test("relecture : on garde les 150 plus récentes de moins de 24 h, on efface le reste", () => {
  const now = Date.now();
  const rows = Array.from({ length: 160 }, (_, i) => ({ key: `search:k${i}`, value: i, savedAt: now - i * 1000, expiresAt: now }));
  rows.push({ key: "promos:vieux", value: 0, savedAt: now - MAX_STALE_MS - 1, expiresAt: now });
  const { keep, drop } = selectPersistedRows(rows, now);
  assert.equal(keep.length, 150);
  assert.equal(keep[0].key, "search:k0");
  assert.ok(drop.includes("promos:vieux"));
  assert.ok(drop.includes("search:k159"));
  assert.equal(drop.length, 11);
});
