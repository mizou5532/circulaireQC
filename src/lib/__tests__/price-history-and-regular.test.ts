import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { verifyAiKeyAgainstProfile } from "../ai-auth";
import { createDefaultAiAccess } from "../ai-key";
import {
  countSnapshotsForPostalCode,
  deleteRegularSnapshotsForKey,
  getDatabaseSummaryStats,
  getPriceHistoryForKeys,
  getRealSnapshotsForKey,
  getRegularPriceStats,
  getTopWeeklyDeals,
  getWeeklyRecordCandidates,
  recordPriceSnapshots,
} from "../db";
import {
  attachTargetUnitScaleToPrice,
  buildProductHistoryVerdict,
  extractSnapshotUnitMetrics,
  formatHistoryVerdictBadge,
  formatHistoryVerdictDetail,
  isWithinComparableHistoryFence,
  projectHistoryForDisplay,
  snapshotSortScore,
} from "../price-history";
import { normalizeProductKey, parseNormalizedUnit } from "../pricing";
import {
  buildRegularPriceTargets,
  computeRegularSnapshotItemId,
  isRegularShelfSnapshot,
  regularObservationsToFlyerItems,
  SHELF_REGULAR_SALE_STORY,
  validateRegularPriceObservations,
} from "../regular-prices";
import {
  pickItemsForDetailEnrichment,
  selectFlyersForHistorySync,
  verifySyncFlyersSecret,
} from "../sync-flyers";
import type { FlyerItem, FlyerSummary, PriceHistoryPoint, UserProfileState } from "../types";

function makeFlyer(overrides: Partial<FlyerSummary> & { id: number; merchant: string }): FlyerSummary {
  const now = new Date();
  const validFrom = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const validTo = new Date(now.getTime() + 5 * 24 * 3600 * 1000).toISOString();
  return {
    merchantId: overrides.merchantId ?? overrides.id,
    merchantLogo: null,
    name: "Circulaire de la semaine",
    validFrom,
    validTo,
    availableFrom: validFrom,
    categories: ["Épicerie"],
    thumbnailUrl: null,
    path: null,
    width: 1000,
    height: 1500,
    resolutions: [100],
    postalCode: "H2X1Y4",
    status: "active",
    isMajorQuebecGrocery: true,
    ...overrides,
  };
}

function makeItem(overrides: Partial<FlyerItem> & { id: number; name: string }): FlyerItem {
  const unitInfo =
    overrides.unitInfo !== undefined
      ? overrides.unitInfo
      : parseNormalizedUnit(overrides.price ?? 4.99, overrides.name, null, null);
  return {
    flyerId: 101,
    merchantId: 1,
    merchant: "Maxi",
    merchantLogo: null,
    normalizedKey: normalizeProductKey(overrides.name),
    brand: null,
    description: null,
    price: 4.99,
    priceDisplay: "4,99 $",
    prePriceText: null,
    postPriceText: null,
    originalPrice: null,
    discountPercent: null,
    saleStory: null,
    cutoutImageUrl: "https://cdn.example.com/item.png",
    validFrom: new Date().toISOString(),
    validTo: new Date(Date.now() + 5 * 86400000).toISOString(),
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Fruits & légumes",
    unitInfo,
    ...overrides,
  };
}

// ============================================================================
// OPTION A — Sync automatique hebdomadaire des circulaires QC
// ============================================================================
describe("Option A — sync-flyers selection, enrichment, auth, and workflow", () => {
  it("prioritizes distinct major Quebec banners before secondary booklets and skips expired flyers", () => {
    const expiredDate = new Date(Date.now() - 4 * 86400000).toISOString();
    const flyers: FlyerSummary[] = [
      makeFlyer({ id: 1, merchant: "Super C", name: "Circulaire principal" }),
      makeFlyer({ id: 2, merchant: "Super C", name: "Cahier festif" }),
      makeFlyer({ id: 3, merchant: "Super C", name: "Cahier Pâques" }),
      makeFlyer({ id: 4, merchant: "Maxi" }),
      makeFlyer({ id: 5, merchant: "IGA" }),
      makeFlyer({ id: 6, merchant: "Metro" }),
      makeFlyer({ id: 7, merchant: "Costco", validTo: expiredDate }),
      makeFlyer({ id: 8, merchant: "Rona", isMajorQuebecGrocery: false }),
    ];

    const picked = selectFlyersForHistorySync(flyers, 4);
    assert.equal(picked.length, 4);
    assert.deepEqual(
      picked.map((f) => f.merchant).sort(),
      ["IGA", "Maxi", "Metro", "Super C"]
    );
    // With higher limit, allows 2nd active Super C booklet, never 3rd, never expired or non-grocery
    const pickedAll = selectFlyersForHistorySync(flyers, 10);
    assert.equal(pickedAll.filter((f) => f.merchant === "Super C").length, 2);
    assert.ok(!pickedAll.some((f) => f.merchant === "Costco"));
    assert.ok(!pickedAll.some((f) => f.merchant === "Rona"));
  });

  it("balances detail enrichment targets across merchants and prioritizes fresh aisles missing unit/originalPrice", () => {
    const items: FlyerItem[] = [
      makeItem({ id: 1, merchant: "Maxi", name: "Pommes", unitInfo: null, originalPrice: null, aisle: "Fruits & légumes" }),
      makeItem({ id: 2, merchant: "Maxi", name: "Savon", unitInfo: null, originalPrice: null, aisle: "Autres" }),
      makeItem({ id: 3, merchant: "IGA", name: "Poitrine de poulet", unitInfo: null, originalPrice: null, aisle: "Viandes & poissons" }),
      makeItem({
        id: 4,
        merchant: "Metro",
        name: "Beurre 454 g",
        price: 4.99,
        originalPrice: 7.49,
        aisle: "Produits laitiers & œufs",
      }),
    ];
    const picked = pickItemsForDetailEnrichment(items, 2);
    assert.equal(picked.length, 2);
    const merchants = new Set(picked.map((p) => p.merchant));
    assert.equal(merchants.size, 2, "must pick across distinct banners");
    assert.ok(!picked.some((p) => p.id === 4), "already has unitInfo and originalPrice");
  });

  it("verifies SYNC_FLYERS_SECRET using timing-safe Bearer comparison", () => {
    // Sur l'ordinateur (pas Vercel), on peut encore lancer sans mot de passe.
    assert.equal(verifySyncFlyersSecret(null, undefined, false), true);
    // Audit 11 déc. (B1) : en ligne, sans mot de passe configuré, personne ne passe.
    assert.equal(verifySyncFlyersSecret(null, undefined, true), false);
    assert.equal(verifySyncFlyersSecret("Bearer quelquechose", "", true), false);
    assert.equal(verifySyncFlyersSecret(null, "super-secret-123"), false);
    assert.equal(verifySyncFlyersSecret("Basic super-secret-123", "super-secret-123"), false);
    assert.equal(verifySyncFlyersSecret("Bearer wrong", "super-secret-123"), false);
    assert.equal(verifySyncFlyersSecret("Bearer super-secret-123", "super-secret-123"), true);
  });

  it("sync-flyers.yml workflow schedules 4 weekly runs and sends enrichLimit", () => {
    const yml = fs.readFileSync(
      path.join(process.cwd(), ".github/workflows/sync-flyers.yml"),
      "utf8"
    );
    assert.match(yml, /cron:\s*"0 1 \* \* 3"/);
    assert.match(yml, /cron:\s*"0 13 \* \* 3"/);
    assert.match(yml, /cron:\s*"0 13 \* \* 4"/);
    assert.match(yml, /cron:\s*"0 13 \* \* 5"/);
    assert.match(yml, /enrichLimit/);
    assert.match(yml, /vars\.CIRCULAIREQC_URL/);
  });
});

// ============================================================================
// OPTION B — Historique normalisé au prix unitaire ($/100g ↔ $/lb, $/100ml)
// ============================================================================
describe("Option B — unit-normalized price history & mixed-format projection", () => {
  it("extracts unit metrics from DB columns, /lb-only, unit_badge fallback, and product name", () => {
    const fromLbOnly = extractSnapshotUnitMetrics({
      price: 1.88,
      merchant_name: "Super C",
      product_name: "Carottes du Québec",
      observed_week: "2026-W40",
      per_lb: 1.88,
      unit_badge: "1,88 $/lb",
    });
    assert.equal(fromLbOnly.dimension, "g");
    assert.equal(fromLbOnly.perLb, 1.88);
    assert.equal(fromLbOnly.per100g, 0.41);
    assert.equal(fromLbOnly.soldByWeight, true);

    const fromBadge = extractSnapshotUnitMetrics({
      price: 2.88,
      merchant_name: "Maxi",
      product_name: "Carottes sac",
      observed_week: "2026-W41",
      unit_badge: "0,21 $/100g",
    });
    assert.equal(fromBadge.per100g, 0.21);
    assert.equal(fromBadge.perLb, 0.95);

    const fromName = extractSnapshotUnitMetrics({
      price: 4.99,
      merchant_name: "IGA",
      product_name: "Beurre Lactantia 454 g",
      observed_week: "2026-W42",
    });
    assert.equal(fromName.dimension, "g");
    assert.equal(fromName.per100g, 1.1);
  });

  it("uses unit-aware outlier fence so mixed pack sizes (1.36 kg vs /lb vs 3 kg) stay comparable while outliers drop", () => {
    const anchor136 = parseNormalizedUnit(2.88, "Carottes sac 1,36 kg", null, null);
    assert.ok(anchor136 && anchor136.per100g === 0.21);

    const bigBag3kg = extractSnapshotUnitMetrics({
      price: 6.49,
      merchant_name: "Costco",
      product_name: "Carottes 3 kg",
      observed_week: "2026-W40",
    });
    // Raw price 6.49 / 2.88 = 2.25 (> 2.15 raw fence!) BUT unit price 0.22 $/100g vs 0.21 $/100g passes!
    assert.equal(
      isWithinComparableHistoryFence(
        { price: 6.49, metrics: bigBag3kg },
        { price: 2.88, unitInfo: anchor136 }
      ),
      true
    );

    const perLbExpensive = extractSnapshotUnitMetrics({
      price: 1.88,
      merchant_name: "IGA",
      product_name: "Carottes",
      observed_week: "2026-W39",
      per_lb: 1.88,
    });
    assert.equal(
      isWithinComparableHistoryFence(
        { price: 1.88, metrics: perLbExpensive },
        { price: 2.88, unitInfo: anchor136 }
      ),
      true
    );

    const crazyOutlier = extractSnapshotUnitMetrics({
      price: 9.99,
      merchant_name: "Metro",
      product_name: "Croustilles carottes 100 g",
      observed_week: "2026-W38",
      per_100g: 9.99,
    });
    assert.equal(
      isWithinComparableHistoryFence(
        { price: 9.99, metrics: crazyOutlier },
        { price: 2.88, unitInfo: anchor136 }
      ),
      false
    );
  });

  it("projects mixed-format history cleanly in $/100g and $/lb, and keeps same-format history in raw $", () => {
    const target136 = parseNormalizedUnit(2.88, "Carottes sac 1,36 kg", null, null);
    const mixedHistory: PriceHistoryPoint[] = [
      {
        date: "2026-10-01T12:00:00.000Z",
        label: "1 oct.",
        price: 1.88,
        merchant: "IGA",
        isRealSnapshot: true,
        sourceType: "snapshot",
        per100g: 0.41,
        perLb: 1.88,
        unitBadge: "1,88 $/lb",
      },
      {
        date: "2026-10-15T12:00:00.000Z",
        label: "15 oct.",
        price: 3.49,
        merchant: "Metro",
        isRealSnapshot: true,
        sourceType: "snapshot",
        per100g: 0.26,
        perLb: 1.16,
      },
      {
        date: "2026-10-29T12:00:00.000Z",
        label: "29 oct.",
        price: 2.88,
        merchant: "Maxi",
        isRealSnapshot: true,
        sourceType: "snapshot",
        per100g: 0.21,
        perLb: 0.96,
      },
    ];

    const proj100g = projectHistoryForDisplay(mixedHistory, {
      weightUnit: "100g",
      targetUnitInfo: target136,
      currentPrice: 2.88,
      regularPrice: 4.99,
    });
    assert.equal(proj100g.mode, "unit");
    assert.equal(proj100g.unitSuffix, "/100g");
    assert.equal(proj100g.minValue, 0.21);
    assert.equal(proj100g.maxValue, 0.41);
    assert.equal(proj100g.points[0].displayPrice, 0.41);
    assert.equal(proj100g.points[0].rawPrice, 1.88);
    assert.ok(proj100g.regularValue && proj100g.regularValue > 0.3 && proj100g.regularValue < 0.4);

    const projLb = projectHistoryForDisplay(mixedHistory, {
      weightUnit: "lb",
      targetUnitInfo: target136,
      currentPrice: 2.88,
      regularPrice: 4.99,
    });
    assert.equal(projLb.mode, "unit");
    assert.equal(projLb.unitSuffix, "/lb");
    assert.equal(projLb.minValue, 0.96);
    assert.equal(projLb.maxValue, 1.88);

    // Same-format product (all 454 g butter packs) stays in raw package price $
    const butterUnit = parseNormalizedUnit(4.99, "Beurre 454 g", null, null);
    const sameFormatHistory: PriceHistoryPoint[] = [
      { date: "2026-10-01", label: "1 oct.", price: 5.99, merchant: "Metro", isRealSnapshot: true, per100g: 1.32, perLb: 5.99 },
      { date: "2026-10-15", label: "15 oct.", price: 5.49, merchant: "IGA", isRealSnapshot: true, per100g: 1.21, perLb: 5.49 },
      { date: "2026-10-29", label: "29 oct.", price: 4.99, merchant: "Maxi", isRealSnapshot: true, per100g: 1.1, perLb: 4.99 },
    ];
    const projSame = projectHistoryForDisplay(sameFormatHistory, {
      weightUnit: "100g",
      targetUnitInfo: butterUnit,
      currentPrice: 4.99,
    });
    assert.equal(projSame.mode, "price");
    assert.equal(projSame.unitSuffix, "");
    assert.equal(projSame.minValue, 4.99);

    // Shrinkflation (454 g vs 400 g = 13.5% difference > 4%) auto-switches to unit mode!
    const shrinkHistory: PriceHistoryPoint[] = [
      { date: "2026-10-01", label: "1 oct.", price: 5.99, merchant: "Metro", isRealSnapshot: true, per100g: 1.32, perLb: 5.99 },
      { date: "2026-10-29", label: "29 oct.", price: 5.49, merchant: "Maxi", isRealSnapshot: true, per100g: 1.37, perLb: 6.22 },
    ];
    const projShrink = projectHistoryForDisplay(shrinkHistory, {
      weightUnit: "100g",
      targetUnitInfo: parseNormalizedUnit(5.49, "Beurre 400 g", null, null),
      currentPrice: 5.49,
    });
    assert.equal(projShrink.mode, "unit");
    assert.equal(projShrink.unitSuffix, "/100g");
  });

  it("scales StatCan points and sorts weekly candidates by unit price when dimension matches", () => {
    const unit = parseNormalizedUnit(2.88, "Carottes 1,36 kg", null, null);
    const scaled = attachTargetUnitScaleToPrice(4.32, unit, 2.88);
    assert.ok(scaled.per100g !== null && Math.abs(scaled.per100g - 0.32) <= 0.01);
    assert.ok(scaled.perLb !== null && scaled.perLb > 1.4);

    assert.ok(
      snapshotSortScore({ price: 2.88, per100g: 0.21 }, "g") <
        snapshotSortScore({ price: 1.88, per100g: 0.41 }, "g")
    );
  });
});

// ============================================================================
// OPTION C — Verdict historique clair sur cartes, Favoris et Fiche produit
// ============================================================================
describe("Option C — product history verdict & bilingual Quebec formatting", () => {
  it("recognizes all_time_low across >= 3 weeks using UNIT price (1.36 kg at $2.88 beats past $1.88/lb!)", () => {
    const unit136 = parseNormalizedUnit(2.88, "Carottes 1,36 kg", null, null);
    const verdict = buildProductHistoryVerdict({
      currentPrice: 2.88,
      currentUnitInfo: unit136,
      currentWeekKey: "2026-W45",
      snapshots: [
        { price: 1.88, merchant_name: "IGA", product_name: "Carottes", observed_week: "2026-W41", per_lb: 1.88, per_100g: 0.41 },
        { price: 3.49, merchant_name: "Metro", product_name: "Carottes 1,36 kg", observed_week: "2026-W42", per_100g: 0.26 },
        { price: 3.29, merchant_name: "Super C", product_name: "Carottes 1,36 kg", observed_week: "2026-W43", per_100g: 0.24 },
      ],
    });
    assert.equal(verdict.status, "all_time_low");
    assert.equal(verdict.basis, "unit");
    assert.equal(verdict.weeksObserved, 4);
    const badge = formatHistoryVerdictBadge(verdict, "100g");
    assert.ok(badge && badge.tone === "green" && badge.label.includes("Plus bas"));
  });

  it("flags cheaper_before and formats badge/detail in $/100g vs $/lb", () => {
    const unit454 = parseNormalizedUnit(5.99, "Beurre 454 g", null, null);
    const verdict = buildProductHistoryVerdict({
      currentPrice: 5.99,
      currentUnitInfo: unit454,
      currentWeekKey: "2026-W45",
      snapshots: [
        {
          price: 4.44,
          merchant_name: "Super C",
          product_name: "Beurre 454 g",
          observed_week: "2026-W40",
          valid_from: "2026-10-01T00:00:00.000Z",
          per_100g: 0.98,
          per_lb: 4.44,
        },
      ],
    });
    assert.equal(verdict.status, "cheaper_before");
    assert.ok((verdict.pctVsBestPast ?? 0) >= 30);

    const badge100g = formatHistoryVerdictBadge(verdict, "100g");
    const badgeLb = formatHistoryVerdictBadge(verdict, "lb");
    assert.ok(badge100g?.label.includes("0,98\u00A0$/100g"));
    assert.ok(badgeLb?.label.includes("4,44\u00A0$/lb"));
    const detail100g = formatHistoryVerdictDetail(verdict, "100g");
    assert.ok(detail100g?.includes("Super C"));
  });

  it("detects fake flyer deal (above_regular) and true shelf discount (below_regular) from Option D shelf observations", () => {
    const butterUnit = parseNormalizedUnit(6.49, "Beurre 454 g", null, null);
    const fakeDeal = buildProductHistoryVerdict({
      currentPrice: 6.49,
      currentUnitInfo: butterUnit,
      currentWeekKey: "2026-W45",
      snapshots: [
        {
          price: 6.29,
          merchant_name: "Metro",
          product_name: "Beurre 454 g",
          observed_week: "2026-W45",
          flyer_id: 0,
          sale_story: SHELF_REGULAR_SALE_STORY,
          per_100g: 1.39,
          per_lb: 6.29,
        },
      ],
    });
    assert.equal(fakeDeal.status, "above_regular");
    const fakeBadge = formatHistoryVerdictBadge(fakeDeal, "100g");
    assert.equal(fakeBadge?.tone, "red");
    assert.ok(fakeBadge?.label.includes("Prix régulier en rayon"));

    const realDeal = buildProductHistoryVerdict({
      currentPrice: 4.44,
      currentUnitInfo: parseNormalizedUnit(4.44, "Beurre 454 g", null, null),
      currentWeekKey: "2026-W45",
      snapshots: [
        {
          price: 6.99,
          merchant_name: "Metro",
          product_name: "Beurre 454 g",
          observed_week: "2026-W45",
          flyer_id: 0,
          sale_story: SHELF_REGULAR_SALE_STORY,
          per_100g: 1.54,
          per_lb: 6.99,
        },
      ],
    });
    assert.equal(realDeal.status, "below_regular");
    const realBadge = formatHistoryVerdictBadge(realDeal, "100g");
    assert.equal(realBadge?.tone, "green");
    assert.ok(realBadge?.label.includes("vs rayon"));

    // Regression: future upcoming week (W+1) must NEVER be treated as "Déjà vu moins cher"
    const withUpcoming = buildProductHistoryVerdict({
      currentPrice: 5.99,
      currentUnitInfo: butterUnit,
      currentWeekKey: "2026-W45",
      snapshots: [
        {
          price: 4.44,
          merchant_name: "Maxi",
          product_name: "Beurre 454 g",
          observed_week: "2026-W46",
          per_100g: 0.98,
          per_lb: 4.44,
        },
      ],
    });
    assert.equal(withUpcoming.status, "building");

    // Regression: liquid shelf regular formats in $/100ml consistently even with 0 past promos
    const juiceDeal = buildProductHistoryVerdict({
      currentPrice: 3.99,
      currentUnitInfo: parseNormalizedUnit(3.99, "Jus d'orange 1,54 L", null, null),
      currentWeekKey: "2026-W45",
      snapshots: [
        {
          price: 5.99,
          merchant_name: "IGA",
          product_name: "Jus d'orange 1,54 L",
          observed_week: "2026-W45",
          flyer_id: 0,
          sale_story: SHELF_REGULAR_SALE_STORY,
          per_100ml: 0.39,
        },
      ],
    });
    assert.equal(juiceDeal.status, "below_regular");
    assert.equal(juiceDeal.shelfRegularPer100ml, 0.39);
    const juiceDetail = formatHistoryVerdictDetail(juiceDeal, "100g");
    assert.ok(juiceDetail?.includes("/100ml"), `Expected /100ml in detail, got: ${juiceDetail}`);
  });
});

// ============================================================================
// OPTION D — Prix réguliers hors circulaire + Sécurité niveau 3 + Agent maison
// ============================================================================
describe("Option D — regular shelf prices validation, SQLite isolation, auth, and home agent CLI", () => {
  it("validates regular observations strictly and blocks SSRF/localhost/non-HTTPS/booleans/future dates", () => {
    const { valid, rejected } = validateRegularPriceObservations([
      {
        merchant: "Metro",
        productName: "Beurre Lactantia salé 454 g",
        price: 7.49,
        sourceUrl: "https://www.metro.ca/epicerie-en-ligne/allees/beurre",
      },
      {
        merchant: "Metro",
        productName: "Produit SSRF",
        price: 4.99,
        sourceUrl: "http://127.0.0.1:3000/secret",
      },
      {
        merchant: "IGA",
        productName: "Produit privé",
        price: 4.99,
        sourceUrl: "https://192.168.1.5/admin",
      },
      {
        merchant: "IGA",
        productName: "Produit metadata sans point",
        price: 4.99,
        sourceUrl: "https://metadata/latest",
      },
      {
        merchant: "Maxi",
        productName: "Prix booléen rejeté",
        price: true as unknown as number,
      },
      {
        merchant: "Maxi",
        productName: "Date future empoisonnée",
        price: 5.99,
        observedAt: "2099-01-01T00:00:00.000Z",
      },
      {
        merchant: "Maxi",
        productName: "Prix absurde",
        price: 999.99,
      },
      {
        merchant: "X",
        productName: "Nom trop court",
        price: 3.99,
      },
    ]);

    assert.equal(valid.length, 1);
    assert.equal(rejected.length, 7);
    assert.equal(valid[0].merchant, "Metro");
    assert.equal(valid[0].price, 7.49);
  });

  it("assigns deterministic negative flyer_item_id and flyer_id = 0 for shelf regular snapshots", () => {
    const id1 = computeRegularSnapshotItemId("Metro", "Beurre Lactantia 454 g");
    const id2 = computeRegularSnapshotItemId("metro", "Beurre Lactantia 454 g");
    assert.equal(id1, id2);
    assert.ok(id1 <= -1_000_000_000, "must stay strictly negative");

    const items = regularObservationsToFlyerItems([
      { merchant: "Metro", productName: "Beurre Lactantia 454 g", price: 7.49 },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].flyerId, 0);
    assert.equal(items[0].saleStory, SHELF_REGULAR_SALE_STORY);
    assert.ok(isRegularShelfSnapshot({ flyer_id: items[0].flyerId, sale_story: items[0].saleStory }));
  });

  it("extracts deduplicated zero-PII targets from profile favorites and staples", () => {
    const profile: UserProfileState = {
      syncCode: "QC-TEST-9999",
      postalCode: "H2X1Y4",
      priceMatchStore: "Maxi",
      loyaltyCards: [],
      halalPreference: false,
      weeklyBudgetTarget: 150,
      familySyncEnabled: false,
      favoriteMerchants: [],
      favoriteProducts: [
        {
          id: "f1",
          label: "Beurre",
          query: "Beurre 454 g",
          targetPrice: 4.99,
          preferredUnit: "100g",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "f2",
          label: "Beurre doublon",
          query: "beurre 454 g",
          targetPrice: 4.5,
          preferredUnit: "100g",
          createdAt: "2026-01-02T00:00:00.000Z",
        },
      ],
      shoppingList: [],
      staples: [{ id: "s1", query: "Lait 2 %", label: "Lait 2 %", quantity: 1 }],
      budgetHistory: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const targets = buildRegularPriceTargets(profile);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].source, "favorite");
    assert.equal(targets[1].source, "staple");
    assert.ok(!JSON.stringify(targets).includes("QC-TEST-9999"), "must not leak syncCode");
  });

  it("isolates shelf regular snapshots (flyer_id = 0) from flyer deals, summary stats, postal counts & updates cleanly", () => {
    const uniqueSuffix = `testrayon${Date.now()}`;
    const prodName = `Beurre Special ${uniqueSuffix} 454 g`;
    const key = normalizeProductKey(prodName);
    const postal = "Z9Z9Z9";
    const shelfItems = regularObservationsToFlyerItems([
      { merchant: "Metro", productName: prodName, price: 7.49 },
    ]);

    const summaryBefore = getDatabaseSummaryStats();
    const postalBefore = countSnapshotsForPostalCode(postal);

    try {
      const inserted = recordPriceSnapshots(shelfItems, postal);
      assert.equal(inserted, 1);

      const summaryAfter = getDatabaseSummaryStats();
      assert.equal(summaryAfter.totalSnapshots, summaryBefore.totalSnapshots, "flyer summary must ignore flyer_id = 0");
      assert.equal(countSnapshotsForPostalCode(postal), postalBefore, "postal seeding count must ignore flyer_id = 0");

      const stats = getRegularPriceStats();
      assert.ok(stats.totalRegularSnapshots >= 1);

      // Upsert intra-week shelf price change works cleanly
      const updatedItems = regularObservationsToFlyerItems([
        { merchant: "Metro", productName: prodName, price: 7.99 },
      ]);
      assert.equal(recordPriceSnapshots(updatedItems, postal), 1);
      const real = getRealSnapshotsForKey(key);
      assert.ok(real.some((r) => r.flyer_id === 0 && r.price === 7.99));

      const withShelf = getPriceHistoryForKeys([key], {
        includeShelfRegular: true,
        observedBefore: "2000-01-01T00:00:00.000Z",
      });
      assert.ok((withShelf.get(key)?.length ?? 0) >= 1, "same-day shelf price stays visible with observedBefore");

      const promoOnly = getPriceHistoryForKeys([key]);
      assert.equal(promoOnly.get(key)?.length ?? 0, 0);

      const deals = getTopWeeklyDeals({ postalCode: postal, limit: 100 });
      assert.ok(!deals.some((d) => d.flyer_id === 0));

      const rec = getWeeklyRecordCandidates({ postalCode: postal, limit: 500 });
      assert.ok(!rec.activeRows.some((d) => d.flyer_id === 0));
    } finally {
      deleteRegularSnapshotsForKey(key);
    }
  });

  it("enforces Level-3 write auth on regular-prices ingestion (read-only key rejected with 403)", () => {
    const syncCode = "QC-HOM1-2345";
    const aiCfg = createDefaultAiAccess(syncCode, { enabled: true, allowWrite: false });
    const profile: UserProfileState = {
      syncCode,
      postalCode: "H2X1Y4",
      priceMatchStore: "Maxi",
      loyaltyCards: [],
      halalPreference: false,
      weeklyBudgetTarget: 150,
      familySyncEnabled: false,
      aiAccess: aiCfg,
      favoriteMerchants: [],
      favoriteProducts: [],
      shoppingList: [],
      staples: [],
      budgetHistory: [],
      updatedAt: new Date().toISOString(),
    };

    const readOk = verifyAiKeyAgainstProfile({ token: aiCfg.apiKey, profile, requiresWrite: false });
    assert.equal(readOk.ok, true);

    const writeDenied = verifyAiKeyAgainstProfile({ token: aiCfg.apiKey, profile, requiresWrite: true });
    assert.equal(writeDenied.ok, false);
    if (!writeDenied.ok) assert.equal(writeDenied.status, 403);
  });

  it("home-server regular-price-agent.mjs executes cleanly in --dry-run mode with a sample JSON file", () => {
    const tmpFile = path.join(os.tmpdir(), `cqc-regular-sample-${Date.now()}.json`);
    fs.writeFileSync(
      tmpFile,
      JSON.stringify([
        {
          merchant: "Metro",
          productName: "Beurre Lactantia 454 g",
          price: 7.49,
          sourceUrl: "https://www.metro.ca/epicerie-en-ligne/recherche?filter=beurre",
        },
      ]),
      "utf8"
    );
    try {
      const output = execFileSync(
        process.execPath,
        [
          path.join(process.cwd(), "tools/home-server/regular-price-agent.mjs"),
          "--input",
          tmpFile,
          "--dry-run",
        ],
        { encoding: "utf8", env: { ...process.env, CIRCULAIREQC_API_KEY: "" } }
      );
      assert.match(output, /Total collecté : 1 prix régulier/);
      assert.match(output, /Mode --dry-run/);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });
});
