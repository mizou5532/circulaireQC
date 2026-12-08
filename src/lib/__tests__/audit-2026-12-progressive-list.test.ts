// Audit déc. 2026 (PERF-8) : le catalogue des Aubaines s'affiche par tranches de 60.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialVisibleCount, nextVisibleCount, PROGRESSIVE_CHUNK } from "../progressive-list";

test("première tranche : 60 cartes, ou moins si la liste est courte", () => {
  assert.equal(PROGRESSIVE_CHUNK, 60);
  assert.equal(initialVisibleCount(463), 60);
  assert.equal(initialVisibleCount(12), 12);
  assert.equal(initialVisibleCount(0), 0);
});

test("« Afficher plus » ajoute 60 cartes sans dépasser le total", () => {
  assert.equal(nextVisibleCount(60, 463), 120);
  assert.equal(nextVisibleCount(420, 463), 463);
  assert.equal(nextVisibleCount(463, 463), 463);
});

test("463 cartes : 8 tranches pour tout voir", () => {
  let n = initialVisibleCount(463);
  let clicks = 0;
  while (n < 463) {
    n = nextVisibleCount(n, 463);
    clicks++;
  }
  assert.equal(clicks, 7);
});
