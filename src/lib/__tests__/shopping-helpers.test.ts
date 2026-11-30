import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AISLE_ROUTE_PRESETS,
  ALL_GROCERY_AISLES,
  computeItemNetPricing,
  computeListMetrics,
  moveAisleInOrder,
  normalizeAisleOrder,
  reorderAisleOrder,
  sortAisleGroups,
} from "../shopping-helpers";
import type { GroceryAisle, ShoppingListItem } from "../types";

function makeListItem(overrides: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return {
    id: "item-1",
    name: "Beurre Lactantia 454 g",
    merchant: "Maxi",
    flyerId: 1,
    flyerItemId: 100,
    price: 5.77,
    originalPrice: 7.49,
    unitBadge: "1,27\u00A0$/100g",
    quantity: 1,
    aisle: "Produits laitiers & œufs",
    checked: false,
    isPriceMatch: false,
    priceMatchTargetStore: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    saleStory: null,
    notes: null,
    createdAt: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

describe("shopping-helpers.ts — Couponing Stack Calculator (#10)", () => {
  it("computes true net price after stacking coupon + cashback + loyalty bonus", () => {
    const item = makeListItem({
      price: 5.77,
      originalPrice: 7.49,
      quantity: 1,
      couponDiscount: 1.0,
      cashbackDiscount: 1.25,
      loyaltyBonusDollars: 0,
    });
    const res = computeItemNetPricing(item);
    assert.equal(res.unitGross, 5.77);
    assert.equal(res.unitCouponStack, 2.25);
    assert.equal(res.unitNet, 3.52);
    assert.equal(res.lineNet, 3.52);
    assert.equal(res.lineCouponSavings, 2.25);
    assert.equal(res.lineFlyerSavings, 1.72);
    assert.equal(res.lineTotalSavings, 3.97);
  });

  it("never lets item net price drop below 0.00 $ even with huge coupon stack", () => {
    const item = makeListItem({
      price: 1.99,
      quantity: 2,
      couponDiscount: 1.5,
      cashbackDiscount: 2.0,
      loyaltyBonusDollars: 1.0,
    });
    const res = computeItemNetPricing(item);
    assert.equal(res.unitNet, 0);
    assert.equal(res.lineNet, 0);
    assert.equal(res.lineCouponSavings, 3.98); // capped at actual lineGross (1.99 * 2)
  });

  it("scales totals and savings accurately for quantity > 1 and remains backward compatible with undefined coupon fields", () => {
    const items = [
      makeListItem({
        id: "a",
        price: 4.0,
        originalPrice: 6.0,
        quantity: 2,
        couponDiscount: 1.0,
        cashbackDiscount: 0.5,
      }),
      makeListItem({
        id: "b",
        price: 3.5,
        originalPrice: null,
        quantity: 1,
        // undefined coupon fields (legacy Supabase profile)
      }),
    ];
    const metrics = computeListMetrics(items);
    assert.equal(metrics.grossTotal, 11.5);
    assert.equal(metrics.netTotal, 8.5); // (4 - 1.5)*2 + 3.5 = 8.5
    assert.equal(metrics.flyerSavings, 4.0); // (6 - 4)*2
    assert.equal(metrics.couponSavings, 3.0); // 1.5 * 2
    assert.equal(metrics.totalSavings, 7.0);
  });
});

describe("shopping-helpers.ts — Custom Aisle Order (#11)", () => {
  it("normalizes partial/duplicate custom orders and appends missing aisles safely without crash", () => {
    const partial: GroceryAisle[] = ["Fruits & légumes", "Fruits & légumes", "Surgelés"];
    const norm = normalizeAisleOrder(partial);
    assert.equal(norm.length, ALL_GROCERY_AISLES.length);
    assert.equal(norm[0], "Fruits & légumes");
    assert.equal(norm[1], "Surgelés");
    assert.equal(new Set(norm).size, ALL_GROCERY_AISLES.length);
  });

  it("moves aisles up/down and reorders via drag-and-drop cleanly", () => {
    const base = normalizeAisleOrder();
    const movedUp = moveAisleInOrder(base, "Surgelés", -1);
    assert.equal(movedUp.indexOf("Surgelés"), base.indexOf("Surgelés") - 1);

    const reordered = reorderAisleOrder(base, base.indexOf("Surgelés"), base.length - 1);
    assert.equal(reordered[reordered.length - 1], "Surgelés");
  });

  it("sorts shopping list aisle groups according to custom order (Fruits first, Surgelés last)", () => {
    const customOrder = AISLE_ROUTE_PRESETS[1].order; // Maxi / Super C: Fruits first, Surgelés near end
    const groups = [
      { group: "Surgelés", items: [] },
      { group: "Garde-manger", items: [] },
      { group: "Fruits & légumes", items: [] },
      { group: "Viandes & poissons", items: [] },
    ];
    const sorted = sortAisleGroups(groups, customOrder);
    assert.deepEqual(
      sorted.map((g) => g.group),
      ["Fruits & légumes", "Viandes & poissons", "Garde-manger", "Surgelés"]
    );
  });
});
