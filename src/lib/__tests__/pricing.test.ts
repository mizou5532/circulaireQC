import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectDietaryTags,
  detectShrinkflation,
  estimateQuickDealScore10,
  formatPriceDisplay,
  normalizeSearchText,
  parseNormalizedUnit,
} from "../pricing";
import type { FlyerItem } from "../types";

function makeItem(overrides: Partial<FlyerItem>): FlyerItem {
  const price = overrides.price !== undefined ? overrides.price : 4.99;
  const name = overrides.name ?? "Produit test";
  const unitInfo =
    overrides.unitInfo !== undefined
      ? overrides.unitInfo
      : parseNormalizedUnit(price, name, overrides.description, overrides.postPriceText);
  return {
    id: 1,
    flyerId: 10,
    merchant: "Maxi",
    name,
    brand: null,
    description: null,
    saleStory: null,
    price,
    originalPrice: null,
    priceDisplay: formatPriceDisplay(price, overrides.prePriceText, overrides.postPriceText),
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 100,
    top: 100,
    bottom: 0,
    aisle: "Autres",
    normalizedKey: "produit-test",
    unitInfo,
    discountPercent: null,
    ...overrides,
  };
}

describe("pricing.ts — normalizeSearchText (#3 accent-insensitive search)", () => {
  it("normalizes accents and French ligatures œ/æ", () => {
    assert.equal(normalizeSearchText("BŒUF haché maigre"), "boeuf hache maigre");
    assert.equal(normalizeSearchText("Crème glacée à l'érable"), "creme glacee a l'erable");
    assert.equal(normalizeSearchText("Œufs blancs 12 un."), "oeufs blancs 12 un.");
  });
});

describe("pricing.ts — formatPriceDisplay & parseNormalizedUnit", () => {
  it("formats Quebec CAD prices cleanly with /lb, /kg, /ch.", () => {
    assert.equal(formatPriceDisplay(4.99, null, "/lb - 11,00$/kg"), "4,99\u00A0$/lb");
    assert.equal(formatPriceDisplay(3.5, null, "ch."), "3,50\u00A0$/ch.");
    assert.equal(formatPriceDisplay(2.5, "2/", null), "2,50\u00A0$ / u.");
    assert.equal(formatPriceDisplay(null, null, null, "2 pour 5 $"), "2 pour 5 $");
  });

  it("computes $/100g and $/lb for packaged weights and direct per-lb prices", () => {
    const butter = parseNormalizedUnit(4.97, "Beurre Lactantia 454 g");
    assert.ok(butter);
    assert.equal(butter.quantity, 454);
    assert.equal(butter.per100g, 1.09);
    assert.equal(butter.perLb, 4.97);

    const chicken = parseNormalizedUnit(4.99, "Poitrine de poulet désossée", "/lb");
    assert.ok(chicken);
    assert.equal(chicken.perLb, 4.99);
    assert.equal(chicken.displayBadge, "4,99\u00A0$/lb");
  });
});

describe("pricing.ts — detectShrinkflation & detectDietaryTags", () => {
  it("detects shrinkflation on 375g bacon vs 500g Quebec reference", () => {
    const unit = parseNormalizedUnit(4.99, "Bacon Schneiders 375 g");
    const shrink = detectShrinkflation("Bacon Schneiders 375 g", unit);
    assert.ok(shrink?.detected);
    assert.equal(shrink.shrinkPercent, 25);
  });

  it("does not flag full 454g butter as shrinkflation", () => {
    const unit = parseNormalizedUnit(4.99, "Beurre Lactantia 454 g");
    const shrink = detectShrinkflation("Beurre Lactantia 454 g", unit);
    assert.equal(shrink, null);
  });

  it("excludes pork/alcohol from Halal detection even at Adonis", () => {
    const pork = detectDietaryTags("Jambon de porc fumé halal?", "Adonis");
    assert.equal(pork.includes("halal"), false);
    const chicken = detectDietaryTags("Poitrine de poulet fraîche", "Adonis");
    assert.equal(chicken.includes("halal"), true);
  });
});

describe("pricing.ts — estimateQuickDealScore10 (#2)", () => {
  it("scores >= 8.5 for a >= 40% verified discount", () => {
    const item = makeItem({
      name: "Céréales familiales 600 g",
      price: 3.99,
      originalPrice: 6.99,
      discountPercent: 43,
    });
    const score = estimateQuickDealScore10(item);
    assert.ok(score >= 8.5, `Expected >= 8.5, got ${score}`);
  });

  it("scores modestly (< 5.5) for a small 5% discount", () => {
    const item = makeItem({
      name: "Craquelins salés 200 g",
      price: 3.79,
      originalPrice: 3.99,
      discountPercent: 5,
    });
    const score = estimateQuickDealScore10(item);
    assert.ok(score < 5.5, `Expected < 5.5, got ${score}`);
  });

  it("returns neutral 5.0 when price is null", () => {
    const item = makeItem({ name: "Produit sans prix", price: null });
    assert.equal(estimateQuickDealScore10(item), 5.0);
  });

  it("detects Quebec staple deals even without originalPrice (butter, boneless chicken, cheddar, eggs, strawberries)", () => {
    const butter = makeItem({ name: "Beurre Lactantia 454 g", price: 4.97 });
    assert.ok(estimateQuickDealScore10(butter) >= 9.0);

    const chicken = makeItem({
      name: "Poitrine de poulet désossée sans peau",
      price: 4.99,
      postPriceText: "/lb",
    });
    assert.ok(estimateQuickDealScore10(chicken) >= 9.0);

    const cheddar = makeItem({ name: "Fromage cheddar P'tit Québec 400 g", price: 4.44 });
    assert.ok(estimateQuickDealScore10(cheddar) >= 8.5);

    const eggs = makeItem({ name: "Œufs blancs gros 12 un.", price: 2.99 });
    assert.ok(estimateQuickDealScore10(eggs) >= 9.0);

    const strawberries = makeItem({ name: "Fraises fraîches 454 g", price: 2.44 });
    assert.ok(estimateQuickDealScore10(strawberries) >= 8.8);
  });

  it("applies shrinkflation penalty cleanly", () => {
    const unit = parseNormalizedUnit(4.99, "Bacon 375 g");
    const shrink = detectShrinkflation("Bacon 375 g", unit);
    const withShrink = makeItem({
      name: "Bacon 375 g",
      price: 4.99,
      originalPrice: 7.99,
      discountPercent: 38,
      unitInfo: unit,
      shrinkflation: shrink,
    });
    const withoutShrink = makeItem({
      name: "Bacon 500 g",
      price: 4.99,
      originalPrice: 7.99,
      discountPercent: 38,
    });
    assert.ok(estimateQuickDealScore10(withShrink) < estimateQuickDealScore10(withoutShrink));
  });
});

import { containsPorkOrAlcohol, detectFlyerTraps } from "../pricing";

describe("pricing.ts — detectFlyerTraps (#5 Quebec circular traps)", () => {
  it("detects multi-buy required traps with fallback single price (Maxi / IGA)", () => {
    const traps = detectFlyerTraps({
      name: "Croustilles Lay's 235 g",
      price: 4.5,
      prePriceText: "2/",
      saleStory: "2 pour 9 $ ou 5,49\u00A0$ ch.",
    });
    const multi = traps.find((t) => t.type === "multi_buy_required");
    assert.ok(multi, "Expected multi_buy_required trap");
    assert.ok(multi.detail.includes("5,49\u00A0$"));
  });

  it("detects member-only pricing (Scène+, Moi, PC Optimum)", () => {
    const scene = detectFlyerTraps({
      name: "Café Van Houtte 340 g",
      price: 7.99,
      saleStory: "Prix membre Scène+ seulement",
    });
    assert.ok(scene.some((t) => t.type === "member_only"));

    const moi = detectFlyerTraps({
      name: "Yogourt grec Liberté",
      price: 4.99,
      disclaimerText: "Avec la carte Moi",
    });
    assert.ok(moi.some((t) => t.type === "member_only"));
  });

  it("detects quantity limit per customer", () => {
    const traps = detectFlyerTraps({
      name: "Beurre Lactantia 454 g",
      price: 4.88,
      disclaimerText: "Limite de 4 par client",
    });
    const lim = traps.find((t) => t.type === "quantity_limit");
    assert.ok(lim);
    assert.equal(lim.badge, "✋ Limite de 4");
  });

  it("detects short-duration offers via keywords or 1-3 day date windows", () => {
    const byKeyword = detectFlyerTraps({
      name: "Poulet entier",
      price: 1.99,
      saleStory: "Vendredi au dimanche seulement",
    });
    assert.ok(byKeyword.some((t) => t.type === "short_duration"));

    const byDates = detectFlyerTraps({
      name: "Saumon Atlantique",
      price: 8.99,
      validFrom: "2026-11-27T00:00:00Z",
      validTo: "2026-11-29T23:59:00Z",
    });
    assert.ok(byDates.some((t) => t.type === "short_duration"));
  });

  it("detects per-100g pricing illusion and calculates exact $/lb equivalent", () => {
    const traps = detectFlyerTraps({
      name: "Fromage Brie de Meaux",
      price: 2.99,
      postPriceText: "/100g",
    });
    const illusion = traps.find((t) => t.type === "per_100g_illusion");
    assert.ok(illusion);
    assert.ok(illusion.detail.includes("13,56\u00A0$/lb"));
    assert.ok(illusion.detail.includes("29,90\u00A0$/kg"));
  });

  it("produces ZERO false positives on a clean standard Quebec weekly special", () => {
    const traps = detectFlyerTraps({
      name: "Beurre Lactantia 454 g",
      price: 4.97,
      validFrom: "2026-11-26T00:00:00Z",
      validTo: "2026-12-02T23:59:00Z",
    });
    assert.equal(traps.length, 0);
  });

  it("strictly detects pork and alcohol for Halal filtering", () => {
    assert.equal(containsPorkOrAlcohol("Côtelettes de porc fraîches"), true);
    assert.equal(containsPorkOrAlcohol("Bière blonde 12 canettes"), true);
    assert.equal(containsPorkOrAlcohol("Poitrine de poulet Zabiha Halal"), false);
  });
});

