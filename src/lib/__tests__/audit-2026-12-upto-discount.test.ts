// Hors rapport (relevé pendant l'audit) : « jusqu'à » est un plafond, jamais le rabais de l'article.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveOfferPricing } from "../offer-pricing";

test("Mayrand : « Jusqu'à 3 $ de rabais » à 6,49 $ ne peut pas faire −76 %", () => {
  const r = resolveOfferPricing({
    name: "Assiette à tarte en aluminium – Titan",
    rawPrice: "6.49",
    prePriceText: "À partir de",
    saleStory: "Jusqu'à 3$ de rabais",
    rawOriginalPrice: "26.99",
    percentOff: 76,
  });
  assert.equal(r.price, 6.49);
  assert.ok(r.discountPercent === null || r.discountPercent <= 32, `rabais ${r.discountPercent}`);
  assert.notEqual(r.originalPrice, 26.99);
});

test("Club Entrepôt : « ÉCONOMISEZ JUSQU'À 80 % » n'est pas le rabais de ces piles", () => {
  const r = resolveOfferPricing({
    name: "PILES ENERGIZER MAX AAA",
    rawPrice: "1.99",
    saleStory: "ÉCONOMISEZ JUSQU'À 80% SUR LES PILES ENERGIZER",
    percentOff: 80,
  });
  assert.equal(r.discountPercent, null);
});

test("un vrai rabais sous le plafond reste affiché", () => {
  const r = resolveOfferPricing({
    name: "Assiette",
    rawPrice: "9.99",
    saleStory: "Jusqu'à 3$ de rabais",
    rawOriginalPrice: "12.99",
  });
  assert.equal(r.discountPercent, 23);
  const p = resolveOfferPricing({
    name: "Piles",
    rawPrice: "8.00",
    saleStory: "Économisez jusqu'à 50 %",
    rawOriginalPrice: "10.00",
  });
  assert.equal(p.discountPercent, 20);
});

test("un petit « jusqu'à 22 % » (Adonis) reste affiché comme avant", () => {
  const r = resolveOfferPricing({ name: "kiwis jaunes ou prunes noires", rawPrice: "6.99", saleStory: "JUSQU'À 22% DE RABAIS", percentOff: 22 });
  assert.equal(r.discountPercent, 22);
});

test("−92 % donné par Flipp seul, sans prix régulier ni texte, n'est pas affiché", () => {
  const r = resolveOfferPricing({ name: "Foudroyeur Rebel Ops Doom Cannon", rawPrice: "39.97", saleStory: "Chute de prix", percentOff: 92 });
  assert.equal(r.discountPercent, null);
  const ok = resolveOfferPricing({ name: "Chaise pivotante", rawPrice: "129.99", rawOriginalPrice: "429.99", percentOff: 70 });
  assert.equal(ok.discountPercent, 70);
  const flippOnly = resolveOfferPricing({ name: "Grille-pain", rawPrice: "19.99", percentOff: 40 });
  assert.equal(flippOnly.discountPercent, 40);
});
