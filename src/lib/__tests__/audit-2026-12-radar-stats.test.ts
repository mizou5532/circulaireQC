// Audit déc. 2026 (§9.1) — Radar Prix : Bas = min des offres listées, Haut = max.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gaugePercentInRange, listedPriceRange } from "../listed-offers";

test("bleuets : 13 offres de 1,97 $ à 14,49 $ → Bas 1,97 $, Haut 14,49 $ (avant : 1,97 / 1,97 / 1,97)", () => {
  const prices = [1.97, 2.49, 2.99, 3.49, 3.99, 3.99, 4.49, 4.99, 5.99, 6.99, 7.99, 9.99, 14.49];
  const r = listedPriceRange(prices.map((price) => ({ price })));
  assert.equal(r.count, 13);
  assert.equal(r.minPrice, 1.97);
  assert.equal(r.maxPrice, 14.49);
  assert.equal(r.medianPrice, 4.49);
});

test("lait : 2 offres listées 6,49 $ et 8,49 $ → Bas 6,49 $ (avant : 5,36 $)", () => {
  const r = listedPriceRange([{ price: 6.49 }, { price: 8.49 }]);
  assert.deepEqual(r, { count: 2, minPrice: 6.49, medianPrice: 7.49, maxPrice: 8.49 });
});

test("souvlaki : 3 offres listées → jamais « — »", () => {
  const r = listedPriceRange([{ price: 4.99 }, { price: 3.99 }, { price: 5.49 }]);
  assert.equal(r.minPrice, 3.99);
  assert.equal(r.medianPrice, 4.99);
  assert.equal(r.maxPrice, 5.49);
});

test("beurre : le Lactantia 125 g à 3,49 $ listé est le Bas ; rabais seul ignoré", () => {
  const r = listedPriceRange([{ price: 4.44 }, { price: 3.49 }, { price: null, isRebateOnly: true }, { price: 5.99 }]);
  assert.equal(r.count, 3);
  assert.equal(r.minPrice, 3.49);
});

test("aucune offre avec prix → tout « — »", () => {
  assert.deepEqual(listedPriceRange([]), { count: 0, minPrice: null, medianPrice: null, maxPrice: null });
});

test("position dans la fourchette", () => {
  assert.equal(gaugePercentInRange(1.97, 1.97, 14.49), 4);
  assert.equal(gaugePercentInRange(14.49, 1.97, 14.49), 96);
  assert.equal(gaugePercentInRange(5, 5, 5), null);
});
