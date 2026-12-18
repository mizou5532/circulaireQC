import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectFlyersForHistorySync } from "../sync-flyers";
import type { FlyerSummary } from "../types";

function flyer(id: number, merchant: string, extra: Partial<FlyerSummary> = {}): FlyerSummary {
  const now = Date.now();
  const validFrom = new Date(now - 86400000).toISOString();
  const validTo = new Date(now + 5 * 86400000).toISOString();
  return {
    id,
    merchant,
    merchantId: id,
    merchantLogo: null,
    name: "Circulaire de la semaine",
    validFrom,
    validTo,
    availableFrom: validFrom,
    categories: ["Groceries"],
    thumbnailUrl: null,
    path: null,
    width: 1000,
    height: 1500,
    resolutions: [],
    postalCode: "H2X1Y4",
    status: "active",
    isMajorQuebecGrocery: true,
    ...extra,
  };
}

describe("18 déc. 2026 (A) — la mise à jour automatique garde les grosses épiceries", () => {
  it("passe IGA, Costco et Pharmaprix avant les petites bannières, même avec un numéro plus grand", () => {
    const small = Array.from({ length: 30 }, (_, i) => flyer(i + 1, `Petit Marché ${i + 1}`));
    const flyers = [...small, flyer(900, "IGA"), flyer(901, "Costco"), flyer(902, "Pharmaprix")];
    const picked = selectFlyersForHistorySync(flyers, 24).map((f) => f.merchant);
    assert.equal(picked.length, 24);
    for (const m of ["IGA", "Costco", "Pharmaprix"]) assert.ok(picked.includes(m), `${m} manque`);
  });

  it("un nom anglais (Shoppers Drug Mart) garde le rang de Pharmaprix", () => {
    const small = Array.from({ length: 30 }, (_, i) => flyer(i + 1, `Petit Marché ${i + 1}`));
    const picked = selectFlyersForHistorySync([...small, flyer(900, "Shoppers Drug Mart")], 24);
    assert.ok(picked.some((f) => f.merchant === "Shoppers Drug Mart"));
  });

  it("compte une seule fois les bannières sœurs Familiprix (même circulaire)", () => {
    const flyers = [
      flyer(1, "Familiprix"),
      flyer(2, "Familiprix Extra"),
      flyer(3, "Familiprix Santé"),
      flyer(4, "Familiprix Clinique"),
      flyer(5, "Maxi"),
      flyer(6, "Petit Marché"),
    ];
    const picked = selectFlyersForHistorySync(flyers, 3).map((f) => f.merchant);
    assert.equal(picked.filter((m) => m.startsWith("Familiprix")).length, 1);
    assert.ok(picked.includes("Maxi"));
    assert.ok(picked.includes("Petit Marché"));
  });

  it("garde le circulaire en cours avant celui de la semaine prochaine pour une même bannière", () => {
    const now = Date.now();
    const up = flyer(1, "Maxi", {
      validFrom: new Date(now + 2 * 86400000).toISOString(),
      availableFrom: new Date(now - 3600000).toISOString(),
      validTo: new Date(now + 9 * 86400000).toISOString(),
      status: "preview",
    });
    const picked = selectFlyersForHistorySync([up, flyer(2, "Maxi")], 1);
    assert.equal(picked[0].id, 2);
  });
});

import {
  canonicalizeMerchantRows,
  countDistinctMerchants,
  filterRowsByMerchants,
} from "../snapshot-merchants";

describe("18 déc. 2026 (B) — un magasin = un seul nom dans l'historique", () => {
  const rows = [
    { merchant_name: "Marche C & T", price: 1 },
    { merchant_name: "Marché C&T", price: 2 },
    { merchant_name: "Supermarche PA", price: 3 },
    { merchant_name: "Club Entrepôt et Wholesale Club", price: 4 },
    { merchant_name: "Club Entrepôt", price: 5 },
    { merchant_name: "Maxi", price: 6 },
  ];

  it("lit les anciens noms sous le nom officiel", () => {
    const names = canonicalizeMerchantRows(rows).map((r) => r.merchant_name);
    assert.deepEqual(names, [
      "Marché C&T",
      "Marché C&T",
      "Supermarché PA",
      "Club Entrepôt",
      "Club Entrepôt",
      "Maxi",
    ]);
  });

  it("un magasin favori trouve aussi ses prix enregistrés sous l'ancien nom", () => {
    const kept = filterRowsByMerchants(rows, ["Club Entrepôt", "Marché C&T"]).map((r) => r.price);
    assert.deepEqual(kept, [1, 2, 4, 5]);
  });

  it("compte un magasin écrit de deux façons une seule fois", () => {
    assert.equal(countDistinctMerchants(rows.map((r) => r.merchant_name)), 4);
  });
});
