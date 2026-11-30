import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildWeeklyPromosReport } from "../promos-engine";
import type { RecordHistoryPoint, SnapshotDealRow } from "../db";

function makeRow(overrides: Partial<SnapshotDealRow>): SnapshotDealRow {
  return {
    flyer_id: 1001,
    flyer_item_id: Math.floor(Math.random() * 1000000),
    merchant_id: 10,
    merchant_name: "Maxi",
    product_name: "Beurre Lactantia 454 g",
    normalized_key: "beurre_lactantia_454g",
    brand: "Lactantia",
    aisle: "Produits laitiers & œufs",
    price: 4.49,
    original_price: 7.49,
    per_100g: 0.99,
    per_lb: 4.49,
    per_100ml: null,
    unit_badge: "0,99\u00A0$/100g",
    sale_story: "Économisez 40 %",
    cutout_image_url: "https://example.com/butter.jpg",
    valid_from: "2026-11-26T00:00:00Z",
    valid_to: "2026-12-02T23:59:59Z",
    ...overrides,
  };
}

describe("promos-engine.ts — Grandes Promos & Surprises de la semaine", () => {
  it("identifies historical lows, multi-aspect categories, and ranks banners with official logos", () => {
    const activeRows: SnapshotDealRow[] = [
      makeRow({
        flyer_item_id: 1,
        merchant_name: "Maxi",
        product_name: "Beurre Lactantia 454 g",
        normalized_key: "beurre_454",
        price: 4.49,
        original_price: 7.99,
        aisle: "Produits laitiers & œufs",
        sale_story: "Économisez 44 %",
      }),
      makeRow({
        flyer_item_id: 2,
        merchant_name: "Super C",
        product_name: "Poitrine de poulet désossée sans peau",
        normalized_key: "poulet_poitrine",
        price: 4.44,
        original_price: 7.99,
        aisle: "Viandes & poissons",
        unit_badge: "4,44\u00A0$/lb",
        sale_story: "Rabais choc 44 %",
      }),
      makeRow({
        flyer_item_id: 3,
        merchant_name: "IGA",
        product_name: "Fraises fraîches 454 g",
        normalized_key: "fraises_454",
        price: 2.49,
        original_price: 5.99,
        aisle: "Fruits & légumes",
        sale_story: "3 jours seulement",
        valid_from: "2026-11-27T00:00:00Z",
        valid_to: "2026-11-29T23:59:59Z",
      }),
      makeRow({
        flyer_item_id: 4,
        merchant_name: "Maxi",
        product_name: "Café moulu Folgers 816 g",
        normalized_key: "cafe_folgers",
        price: 9.99,
        original_price: 16.99,
        aisle: "Boissons",
        sale_story: "3 000 points PC Optimum",
      }),
      makeRow({
        flyer_item_id: 5,
        merchant_name: "Super C",
        product_name: "Côtelettes de porc fraîches",
        normalized_key: "porc_cotelettes",
        price: 2.99,
        original_price: 5.99,
        aisle: "Viandes & poissons",
        sale_story: "50 % de rabais",
      }),
    ];

    const historyByKey = new Map<string, RecordHistoryPoint[]>([
      [
        "beurre_454",
        [
          { normalized_key: "beurre_454", product_name: "Beurre Lactantia 454 g", merchant_name: "Maxi", price: 5.99, observed_week: "2026-W42" },
          { normalized_key: "beurre_454", product_name: "Beurre Lactantia 454 g", merchant_name: "IGA", price: 5.49, observed_week: "2026-W45" },
          { normalized_key: "beurre_454", product_name: "Beurre Lactantia 454 g", merchant_name: "Maxi", price: 4.49, observed_week: "2026-W48" },
        ],
      ],
    ]);

    const report = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: false,
      backend: "supabase",
      activeRows,
      historyByKey,
      nowDate: new Date("2026-11-28T12:00:00Z"),
    });

    assert.equal(report.stats.totalAnalyzed, 5);
    assert.ok(report.stats.historicalLowsCount >= 1);
    assert.ok(report.biggestSurprises.length >= 4);
    const butterDeal = report.pantryDairyHits.find((i) => i.id === 1);
    assert.ok(butterDeal);
    assert.equal(butterDeal.unitInfo?.per100g, 0.99);
    assert.ok(report.proteinShocks.some((i) => i.id === 2));
    assert.ok(report.produceSurprises.some((i) => i.id === 3));
    assert.ok(report.loyaltyAndFlash.some((i) => i.id === 3 || i.id === 4));

    // Official logos resolved on banner leaderboard
    const maxiRank = report.bannerLeaderboard.find((b) => b.merchant === "Maxi");
    assert.ok(maxiRank);
    assert.equal(maxiRank.merchantLogo, "/icons/logos/maxi.svg");
    const superCRank = report.bannerLeaderboard.find((b) => b.merchant === "Super C");
    assert.ok(superCRank);
    assert.equal(superCRank.merchantLogo, "/icons/logos/super-c.png");
  });

  it("strictly excludes pork & alcohol in Halal mode and excludes strict traps when noTrapsOnly is enabled", () => {
    const activeRows: SnapshotDealRow[] = [
      makeRow({
        flyer_item_id: 10,
        merchant_name: "Maxi",
        product_name: "Bacon fumé de porc 375 g",
        normalized_key: "bacon_porc",
        price: 3.49,
        original_price: 7.99,
      }),
      makeRow({
        flyer_item_id: 11,
        merchant_name: "IGA",
        product_name: "Fromage cheddar 400 g",
        normalized_key: "cheddar_400",
        price: 3.99,
        original_price: 7.49,
        sale_story: "Prix membre Scène+ seulement",
      }),
      makeRow({
        flyer_item_id: 12,
        merchant_name: "Adonis",
        product_name: "Poitrine de poulet halal fraîche",
        normalized_key: "poulet_halal",
        price: 5.49,
        original_price: 8.99,
        aisle: "Viandes & poissons",
        sale_story: "Rabais 39 %",
      }),
    ];

    const halalReport = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: true,
      noTrapsOnly: true,
      backend: "sqlite",
      activeRows,
      historyByKey: new Map(),
    });

    assert.equal(halalReport.stats.totalAnalyzed, 1);
    assert.equal(halalReport.biggestSurprises[0].id, 12);
    assert.equal(halalReport.biggestSurprises[0].merchantLogo, "/icons/logos/adonis.png");
  });

  it("produces 100% deterministic ordering regardless of input row arrival order and rejects legacy fake Costco $5 meat rebates", () => {
    const fixedDate = new Date("2026-11-28T12:00:00Z");
    const rows: SnapshotDealRow[] = [
      makeRow({
        flyer_item_id: 201,
        merchant_name: "Costco",
        product_name: "Poitrine de poulet désossée sans peau",
        normalized_key: "poulet_costco_bogus",
        aisle: "Viandes & poissons",
        price: 5.0,
        original_price: 10.0,
        sale_story: "Rabais instantané Costco de 5,00\u00A0$ en entrepôt",
      }),
      makeRow({
        flyer_item_id: 202,
        merchant_name: "Maxi",
        product_name: "Beurre Lactantia 454 g",
        normalized_key: "beurre_lactantia",
        price: 4.88,
        original_price: 7.49,
        sale_story: "Économisez 35 %",
      }),
      makeRow({
        flyer_item_id: 203,
        merchant_name: "Super C",
        product_name: "Fromage cheddar P'tit Québec 400 g",
        normalized_key: "cheddar_ptit_quebec",
        price: 4.44,
        original_price: 7.99,
        sale_story: "Rabais 44 %",
      }),
      makeRow({
        flyer_item_id: 204,
        merchant_name: "IGA",
        product_name: "Saumon frais de l'Atlantique",
        normalized_key: "saumon_frais",
        aisle: "Viandes & poissons",
        price: 8.99,
        original_price: 14.99,
        unit_badge: "8,99\u00A0$/lb",
        sale_story: "Rabais 40 %",
      }),
    ];

    const reportA = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: false,
      backend: "supabase",
      activeRows: rows,
      historyByKey: new Map(),
      nowDate: fixedDate,
    });
    const reportB = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: false,
      backend: "supabase",
      activeRows: [...rows].reverse(),
      historyByKey: new Map(),
      nowDate: fixedDate,
    });

    // Legacy bogus Costco $5 meat rebate must be completely excluded
    assert.equal(
      reportA.biggestSurprises.some((i) => i.id === 201),
      false,
      "Bogus Costco $5/-50% chicken rebate row must be excluded"
    );
    assert.deepEqual(
      reportA.biggestSurprises.map((i) => i.id),
      reportB.biggestSurprises.map((i) => i.id),
      "Ordering must be 100% deterministic regardless of DB row order"
    );
    assert.ok(reportA.weekLabel && reportA.weekLabel.startsWith("Semaine du"));
  });
});
