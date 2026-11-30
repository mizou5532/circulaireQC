import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeUnifiedDealScore } from "../deal-score";
import {
  describePlannerUnit,
  filterPlannerOffers,
  plannerLineCost,
  sortPlannerOffers,
} from "../planner-engine";
import { classifyAisle, estimateQuickDealScore10, formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import { detectQueryIntentLoose } from "../query-relevance";
import type { FlyerItem } from "../types";

let nextId = 1;
function item(o: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = o.price !== undefined ? o.price : 4.99;
  return {
    id: o.id ?? nextId++,
    flyerId: 1,
    merchant: o.merchant ?? "Maxi",
    name: o.name,
    brand: null,
    description: o.description ?? null,
    saleStory: null,
    price,
    originalPrice: o.originalPrice ?? null,
    priceDisplay: formatPriceDisplay(price, null, o.postPriceText ?? null),
    prePriceText: null,
    postPriceText: o.postPriceText ?? null,
    discountPercent: o.discountPercent ?? null,
    validFrom: null,
    validTo: null,
    unitInfo:
      o.unitInfo !== undefined ? o.unitInfo : parseNormalizedUnit(price, o.name, o.description, o.postPriceText),
    aisle: classifyAisle(o.name, o.description),
    dietaryTags: [],
    loyaltyInfo: o.loyaltyInfo,
    isRebateOnly: o.isRebateOnly,
  } as unknown as FlyerItem;
}

describe("V3.5 Lot 2 — [P0-5] Planificateur fiable", () => {
  it("intention souple des incontournables", () => {
    assert.equal(detectQueryIntentLoose("poulet halal")?.id, "chicken");
    assert.equal(detectQueryIntentLoose("Beurre 454 g")?.id, "butter");
    assert.equal(detectQueryIntentLoose("Lait 2 L / 4 L")?.id, "milk");
    assert.equal(detectQueryIntentLoose("Œufs (12 un.)")?.id, "eggs");
    assert.equal(detectQueryIntentLoose("fromage cheddar")?.id, "cheddar");
    assert.equal(detectQueryIntentLoose("Fromage cheddar / mozzarella")?.id, "cheese");
    assert.equal(detectQueryIntentLoose("boeuf hache halal")?.id, "ground_beef");
    assert.equal(detectQueryIntentLoose("riz basmati"), null);
  });

  it("exclut lait de coco, pain de suif, gobelets, burger, beurre à l'ail, Home Hardware", () => {
    const lait = filterPlannerOffers(
      "lait",
      [item({ name: "Lait de coco 400 ml", price: 0.89 }), item({ name: "Lait 2 % Natrel 4 L", price: 6.49 })],
      { halal: false }
    );
    assert.deepEqual(lait.map((i) => i.name), ["Lait 2 % Natrel 4 L"]);

    const pain = filterPlannerOffers(
      "pain",
      [
        item({ name: "Pain de suif pour oiseaux", price: 1.47, merchant: "Home Hardware" }),
        item({ name: "Pain tranché Villaggio", price: 2.99 }),
      ],
      { halal: false }
    );
    assert.deepEqual(pain.map((i) => i.name), ["Pain tranché Villaggio"]);

    const cafe = filterPlannerOffers(
      "cafe",
      [item({ name: "Gobelets à café 50 un.", price: 2.99 }), item({ name: "Café moulu Maxwell House 925 g", price: 9.99 })],
      { halal: false }
    );
    assert.deepEqual(cafe.map((i) => i.name), ["Café moulu Maxwell House 925 g"]);
    assert.equal(filterPlannerOffers("cafe", [item({ name: "Crémier à café 400 ml", price: 2.99 })], { halal: false }).length, 0);
    assert.equal(filterPlannerOffers("lait", [item({ name: "Lait frappé ou lait aromatisé 310 ml", price: 1.25 })], { halal: false }).length, 0);
    assert.equal(filterPlannerOffers("lait", [item({ name: "NEILSON LAIT DE BEURRE", price: 2.49 })], { halal: false }).length, 0);

    const boeuf = filterPlannerOffers(
      "boeuf hache",
      [item({ name: "Burgers de bœuf haché surgelés", price: 9.99 }), item({ name: "Bœuf haché mi-maigre", price: 3.99, postPriceText: "/lb" })],
      { halal: false }
    );
    assert.deepEqual(boeuf.map((i) => i.name), ["Bœuf haché mi-maigre"]);

    const beurre = filterPlannerOffers(
      "beurre",
      [item({ name: "Beurre à l'ail 125 g", price: 2.49 }), item({ name: "Beurre Lactantia 454 g", price: 4.97 })],
      { halal: false }
    );
    assert.deepEqual(beurre.map((i) => i.name), ["Beurre Lactantia 454 g"]);
  });

  it("halal exclut porc / alcool", () => {
    const res = filterPlannerOffers(
      "poulet halal",
      [item({ name: "Poulet et bacon en brochettes", price: 5.99 }), item({ name: "Poitrines de poulet halal", price: 4.49, postPriceText: "/lb" })],
      { halal: true }
    );
    assert.deepEqual(res.map((i) => i.name), ["Poitrines de poulet halal"]);
  });

  it("offres sans format ne masquent pas la meilleure offre au /lb (cas réel Adonis 3,99\u00A0$/lb)", () => {
    const offers = [
      item({ name: "Poitrine de poulet", price: 2.29, postPriceText: "le 100 g" }),
      item({ name: "Poitrines de poulet avec dos", price: 3.99, postPriceText: "/lb" }),
      item({ name: "Poitrine de poulet marinée", price: 5.49, unitInfo: null }),
      item({ name: "Poitrines de poulet Irrésistible", price: 5.99, unitInfo: null }),
      item({ name: "Morceaux de poitrine Great Value", price: 9.77, unitInfo: null }),
    ];
    assert.equal(sortPlannerOffers(offers, new Set())[0].name, "Poitrines de poulet avec dos");
  });

  it("vendu au poids : 2,29\u00A0$/100 g (10,39\u00A0$/lb) ne bat jamais 4,49\u00A0$/lb", () => {
    const deli = item({ name: "Poitrine de poulet", price: 2.29, postPriceText: "/100 g" });
    const fresh = item({ name: "Poitrines de poulet désossées", price: 4.49, postPriceText: "/lb" });
    const sorted = sortPlannerOffers([deli, fresh], new Set());
    assert.equal(sorted[0].name, fresh.name);
  });

  it("coût de ligne et libellé d'unité explicites", () => {
    const fresh = item({ name: "Poitrines de poulet", price: 3.99, postPriceText: "/lb" });
    assert.equal(plannerLineCost(fresh, 2, new Set()), 7.98);
    assert.match(describePlannerUnit(fresh, 1), /3,99.*\/lb · estimé 1 lb/);
    const butter = item({ name: "Beurre Lactantia 454 g", price: 4.97 });
    assert.equal(describePlannerUnit(butter, 1), "format 454 g");
  });

  it("prix net fidélité appliqué seulement si la carte est cochée", () => {
    const pc = item({
      name: "Beurre Lactantia 454 g",
      price: 4.97,
      loyaltyInfo: { program: "pc_optimum", programLabel: "PC Optimum", points: 1000, dollarValue: 1, netPrice: 3.97, label: "" },
    } as Partial<FlyerItem> & { name: string });
    assert.equal(plannerLineCost(pc, 1, new Set()), 4.97);
    assert.equal(plannerLineCost(pc, 1, new Set(["pc_optimum"])), 3.97);
  });
});

describe("V3.5 Lot 2 — [P0-6] Note unifiée fiche ↔ grille", () => {
  it("Beurre Lactantia 4,97\u00A0$ avec IGA à 4,77\u00A0$ → « Très bon prix » ~8,4 (jamais 39/100)", () => {
    const quick = estimateQuickDealScore10(item({ name: "Beurre Lactantia 454 g", price: 4.97 }));
    assert.ok(quick >= 8.5, `note grille attendue élevée, reçue ${quick}`);
    const r = computeUnifiedDealScore({
      quickScore10: quick,
      percentVsRegular: null,
      percentVsMedian: 0,
      overpayPct: ((4.97 - 4.77) / 4.77) * 100,
      distinctBanners: 5,
    });
    assert.equal(r.tier, "very_good");
    assert.ok(r.dealScore >= 78 && r.dealScore <= 84, `score ${r.dealScore}`);
  });

  it("meilleur prix multi-bannières reste ≥ note de la grille", () => {
    const r = computeUnifiedDealScore({
      quickScore10: 9.2,
      percentVsRegular: null,
      percentVsMedian: -4,
      overpayPct: null,
      distinctBanners: 5,
    });
    assert.ok(r.dealScore >= 92);
    assert.equal(r.tier, "exceptional");
  });

  it("gros surcoût (+50 %) → peu avantageux", () => {
    const r = computeUnifiedDealScore({
      quickScore10: 5.4,
      percentVsRegular: null,
      percentVsMedian: 20,
      overpayPct: 52,
      distinctBanners: 4,
    });
    assert.equal(r.tier, "weak");
  });

  it("rabais sur prix régulier bonifie une note grille moyenne", () => {
    const r = computeUnifiedDealScore({
      quickScore10: 5.4,
      percentVsRegular: -30,
      percentVsMedian: null,
      overpayPct: null,
      distinctBanners: 1,
    });
    assert.ok(r.dealScore >= 80);
  });
});
