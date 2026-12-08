// Audit déc. 2026 (§5.4) : bouts de texte du magasin recopiés tels quels après le prix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPriceDisplay } from "../pricing";

const clean = (s: string) => s.replace(/\s/g, " ");

test("« |CHQ » (chaque) devient /ch., sans barre verticale", () => {
  assert.equal(clean(formatPriceDisplay(2.99, null, "|CHQ")), "2,99 $/ch.");
  assert.equal(clean(formatPriceDisplay(2.99, null, "CHQ")), "2,99 $/ch.");
});

test("un renvoi de bas de page (†) ou un « + » seul ne s'affiche pas", () => {
  assert.equal(clean(formatPriceDisplay(4.49, null, "†")), "4,49 $");
  assert.equal(clean(formatPriceDisplay(4.49, null, "$†")), "4,49 $");
  assert.equal(clean(formatPriceDisplay(4.49, null, "+")), "4,49 $");
  assert.equal(clean(formatPriceDisplay(4.49, null, "+†")), "4,49 $");
});

test("« .lb » est une coquille de /lb", () => {
  assert.equal(clean(formatPriceDisplay(1.99, null, ".lb")), "1,99 $/lb");
});

test("les suffixes utiles restent comme avant", () => {
  assert.equal(clean(formatPriceDisplay(5.99, null, "+tx")), "5,99 $ +tx");
  assert.equal(clean(formatPriceDisplay(5.99, null, "/SAC")), "5,99 $ /SAC");
  assert.equal(clean(formatPriceDisplay(5.99, null, "ch.")), "5,99 $/ch.");
  assert.equal(clean(formatPriceDisplay(5.99, null, "/lb")), "5,99 $/lb");
});

import { cleanFlyerBrand } from "../flyer-title";

test("la marque « PAS AFFICHÉ » n'est pas une marque", () => {
  assert.equal(cleanFlyerBrand("PAS AFFICHÉ"), null);
  assert.equal(cleanFlyerBrand("N/A"), null);
  assert.equal(cleanFlyerBrand(null), null);
  assert.equal(cleanFlyerBrand("PAS DU tout"), "PAS DU tout");
  assert.equal(cleanFlyerBrand("Que Pasa"), "Que Pasa");
});

import { parseNormalizedUnit } from "../pricing";
import { resolveItemPricing } from "../flipp";

test("oranges Tigre Géant : « CH. » mais « 0.29/100 g » = 1,32 $/lb, donc prix à la livre", () => {
  const desc = "3 lb Produit de l'Afrique du Sud, #1291160, 0.29/100 g";
  const unit = parseNormalizedUnit(1.32, "oranges sans pépins en sac", desc, "CH.");
  assert.equal(unit?.pricedPer, "lb");
  assert.equal(unit?.per100g, 0.29);
  const r = resolveItemPricing({ name: "oranges sans pépins en sac", rawPrice: "1.32", postPriceText: "CH.", description: desc });
  assert.equal(r.priceDisplay.replace(/\s/g, " "), "1,32 $/lb");
});

test("un sac de 1 lb vendu à l'unité reste à l'unité (lecture ambiguë écartée)", () => {
  const unit = parseNormalizedUnit(1.32, "carottes", "sac de 1 lb, 0.29/100 g", "CH.");
  assert.notEqual(unit?.pricedPer, "lb");
});
