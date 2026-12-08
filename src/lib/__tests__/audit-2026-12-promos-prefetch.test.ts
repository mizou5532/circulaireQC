// Audit déc. 2026 (PERF-4) — Aubaines préparées en arrière-plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchPromosReport, prefetchPromos, promosCacheKey, shouldPrefetchPromos } from "../promos-prefetch";
import { getClientCache } from "../client-cache";

test("pas de préchargement en économie de données ni sur réseau lent", () => {
  assert.equal(shouldPrefetchPromos(undefined), true);
  assert.equal(shouldPrefetchPromos({ effectiveType: "4g" }), true);
  assert.equal(shouldPrefetchPromos({ saveData: true, effectiveType: "4g" }), false);
  assert.equal(shouldPrefetchPromos({ effectiveType: "3g" }), false);
  assert.equal(shouldPrefetchPromos({ effectiveType: "2g" }), false);
});

test("même clé que l'écran des Aubaines", () => {
  assert.equal(promosCacheKey("H2X1Y4"), "promos:v43:H2X1Y4:");
  assert.equal(promosCacheKey("H2X1Y4", "Maxi,Metro"), "promos:v43:H2X1Y4:Maxi,Metro");
});

test("deux demandes identiques en même temps = un seul appel réseau ; un rapport complet est gardé", async () => {
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({ complete: true, deals: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    const [a, b] = await Promise.all([fetchPromosReport("G1A1A1"), fetchPromosReport("G1A1A1")]);
    assert.equal(calls, 1);
    assert.deepEqual(a, b);
    assert.equal(await prefetchPromos("G1A1A2"), true);
    assert.ok(getClientCache(promosCacheKey("G1A1A2")));
    // Déjà frais sur l'appareil : aucun nouvel appel.
    const before = calls;
    assert.equal(await prefetchPromos("G1A1A2"), false);
    assert.equal(calls, before);
  } finally {
    globalThis.fetch = original;
  }
});

test("un rapport incomplet n'est pas gardé par le préchargement", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ complete: false }), { status: 200 })) as typeof fetch;
  try {
    assert.equal(await prefetchPromos("G1A1A3"), false);
    assert.equal(getClientCache(promosCacheKey("G1A1A3")), undefined);
  } finally {
    globalThis.fetch = original;
  }
});
