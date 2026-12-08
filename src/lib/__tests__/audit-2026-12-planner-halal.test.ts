/**
 * Audit déc. 2026 — §7.5 : le Mode Halal du Planificateur change vraiment les suggestions.
 *
 * Avant : « lait » + « œufs », Mode Halal activé puis désactivé → mêmes résultats au sou près, aucune
 * mention halal ; « bœuf haché » en Mode Halal retombait sur le bœuf haché Mayrand (non halal) quand la
 * recherche « bœuf haché halal » ne trouvait rien.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterPlannerOffers, plannerHalalNote, plannerHalalScope } from "../planner-engine";
import { classifyAisle, formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import type { DietaryTag, FlyerItem } from "../types";

let nextId = 1;
function item(o: Partial<FlyerItem> & { name: string; tags?: DietaryTag[] }): FlyerItem {
  const price = o.price ?? 4.99;
  return {
    id: nextId++,
    flyerId: 1,
    merchant: o.merchant ?? "Maxi",
    name: o.name,
    brand: null,
    description: o.description ?? null,
    saleStory: null,
    price,
    originalPrice: null,
    priceDisplay: formatPriceDisplay(price, null, o.postPriceText ?? null),
    prePriceText: null,
    postPriceText: o.postPriceText ?? null,
    discountPercent: null,
    validFrom: null,
    validTo: null,
    unitInfo: parseNormalizedUnit(price, o.name, o.description, o.postPriceText),
    aisle: classifyAisle(o.name, o.description),
    dietaryTags: o.tags ?? [],
  } as unknown as FlyerItem;
}

describe("Audit déc. 2026 (§7.5) — Mode Halal du Planificateur", () => {
  it("viandes = halal certifié ; lait, œufs, fruits = halal par nature", () => {
    assert.equal(plannerHalalScope("bœuf haché"), "certified");
    assert.equal(plannerHalalScope("Poulet (poitrines / cuisses)"), "certified");
    assert.equal(plannerHalalScope("saucisses"), "certified");
    assert.equal(plannerHalalScope("lait"), "natural");
    assert.equal(plannerHalalScope("Œufs (12 un.)"), "natural");
    assert.equal(plannerHalalScope("bananes"), "natural");
  });

  it("en Mode Halal, une viande non badgée halal n'est jamais proposée (plus de repli Mayrand)", () => {
    const offers = [
      item({ name: "Bœuf haché mi-maigre", merchant: "Mayrand", price: 4.59, postPriceText: "/lb" }),
      item({ name: "Bœuf haché extra-maigre", merchant: "Adonis", price: 5.99, postPriceText: "/lb", tags: ["halal"] }),
    ];
    const off = filterPlannerOffers("bœuf haché", offers, { halal: false });
    const on = filterPlannerOffers("bœuf haché", offers, { halal: true });
    assert.equal(off.length, 2);
    assert.deepEqual(on.map((o) => o.merchant), ["Adonis"]);
    assert.equal(filterPlannerOffers("bœuf haché", [offers[0]], { halal: true }).length, 0);
  });

  it("produits halal par nature : sans porc, alcool ni gélatine", () => {
    const offers = [
      item({ name: "Yogourt grec nature 750 g" }),
      item({ name: "Yogourt aux fruits avec gélatine 650 g" }),
      item({ name: "Yogourt au rhum et raisins 500 g" }),
    ];
    assert.equal(filterPlannerOffers("yogourt", offers, { halal: false }).length, 3);
    assert.deepEqual(
      filterPlannerOffers("yogourt", offers, { halal: true }).map((o) => o.name),
      ["Yogourt grec nature 750 g"]
    );
  });

  it("chaque suggestion porte la mention halal ; sans offre halal, on le dit", () => {
    assert.equal(plannerHalalNote("lait", false, true), null);
    assert.match(plannerHalalNote("lait", true, true) ?? "", /Halal par nature/);
    assert.match(plannerHalalNote("bœuf haché", true, true) ?? "", /Halal certifié/);
    assert.match(plannerHalalNote("bœuf haché", true, false) ?? "", /Aucune offre halal certifiée/);
  });
});

describe("Audit déc. 2026 — Planificateur : « saucisses » ne propose pas de sauce", () => {
  it("sans famille connue, le mot cherché doit être dans l'offre", () => {
    const offers = [
      item({ name: "St-Hubert sauce | St‑Hubert sauce", price: 1.25 }),
      item({ name: "Saucisses italiennes douces 375 g", price: 3.99 }),
      item({ name: "Saucisse de Toulouse 500 g", price: 5.49 }),
    ];
    assert.deepEqual(
      filterPlannerOffers("saucisses", offers, { halal: false }).map((o) => o.name),
      ["Saucisses italiennes douces 375 g", "Saucisse de Toulouse 500 g"]
    );
    assert.equal(filterPlannerOffers("riz basmati 2 kg", [item({ name: "Riz basmati Tilda 2 kg" })], { halal: false }).length, 1);
  });
});
