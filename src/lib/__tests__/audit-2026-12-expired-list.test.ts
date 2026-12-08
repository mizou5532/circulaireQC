/**
 * Audit déc. 2026 — §9.4 : des piles Duracell expirées (21,59 $) ajoutées à la liste faisaient passer le
 * total de 16,99 $ à 38,58 $ et les « économies » de 2,30 $ à 8,30 $.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeListMetrics, isExpiredListItem } from "../shopping-helpers";
import type { ShoppingListItem } from "../types";

const NOW = new Date("2026-12-08T15:00:00-05:00");
function entry(o: Partial<ShoppingListItem> & { name: string; price: number | null }): ShoppingListItem {
  return {
    id: o.name,
    merchant: "Maxi",
    flyerId: 1,
    flyerItemId: 1,
    originalPrice: null,
    unitBadge: null,
    quantity: 1,
    aisle: "Garde-manger",
    checked: false,
    isPriceMatch: false,
    priceMatchTargetStore: null,
    cutoutImageUrl: null,
    validFrom: "2026-12-03T05:00:00+00:00",
    validTo: "2026-12-10T04:59:59+00:00",
    saleStory: null,
    notes: null,
    createdAt: "2026-12-08T12:00:00Z",
    ...o,
  } as ShoppingListItem;
}

describe("Audit déc. 2026 (§9.4) — un article expiré ne compte jamais dans les totaux", () => {
  const fraises = entry({ name: "Fraises 454 g", price: 16.99, originalPrice: 19.29 });
  const piles = entry({
    name: "Piles Duracell AA, 24 un.",
    price: 21.59,
    originalPrice: 27.59,
    validFrom: "2026-11-19T05:00:00+00:00",
    validTo: "2026-11-26T04:59:59+00:00",
  });

  it("détecte l'article expiré", () => {
    assert.equal(isExpiredListItem(piles, NOW), true);
    assert.equal(isExpiredListItem(fraises, NOW), false);
  });

  it("total et économies identiques avec ou sans l'article expiré", () => {
    const sans = computeListMetrics([fraises], NOW);
    const avec = computeListMetrics([fraises, piles], NOW);
    assert.equal(avec.netTotal, 16.99);
    assert.equal(avec.grossTotal, sans.grossTotal);
    assert.equal(avec.totalSavings, 2.3);
    assert.equal(avec.expiredCount, 1);
  });

  it("un Imbattable expiré ne compte pas comme preuve", () => {
    const pm = { ...piles, isPriceMatch: true };
    assert.equal(computeListMetrics([fraises, pm], NOW).priceMatchCount, 0);
  });

  it("un article sans dates (ajout manuel) compte toujours", () => {
    const manuel = entry({ name: "Pain", price: 3.49, validFrom: null, validTo: null, flyerId: null, flyerItemId: null });
    assert.equal(computeListMetrics([manuel], NOW).netTotal, 3.49);
  });
});
