import { test } from "node:test";
import assert from "node:assert/strict";
import { favoriteSignal, signalGaugePct } from "../favorite-signal";

test("M6 : « Attends » met la mini-jauge dans le rouge, pas dans le vert", () => {
  const s = favoriteSignal({ targetPrice: 2, bestPrice: 5, perContainerPrice: null, score10: 5.4, merchant: "Maxi" });
  assert.equal(s.signal, "wait");
  // La position parmi les offres (0 %) disait vert; le verdict gagne.
  assert.ok(signalGaugePct(s.signal, 0) > 58);
});

test("M6 : « Objectif atteint » reste dans le vert", () => {
  const s = favoriteSignal({ targetPrice: 5, bestPrice: 4, perContainerPrice: null, score10: 5, merchant: "IGA" });
  assert.ok(signalGaugePct(s.signal, 90) < 32);
});

test("M6 : sans offre, on garde la position d'origine", () => {
  assert.equal(signalGaugePct("none", 60), 60);
});
