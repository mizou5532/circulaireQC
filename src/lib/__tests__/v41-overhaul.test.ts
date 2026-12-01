import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../appearance";
import {
  applyFavoriteProductFilters,
  extractAvailableOfferFacets,
  getSmartExclusionPresets,
  isDairyMilkQuery,
  isPlantBasedExcludedForFavorite,
  sortFavoriteOffers,
  summarizeFavoriteFilters,
  type WatchOfferCandidate,
} from "../favorite-filters";
import {
  clampDefaultStartZoom,
  DEFAULT_FLYER_DEVICE_NAV_PREFS,
  DEFAULT_FLYER_START_ZOOM,
  MAX_FLYER_ZOOM_LEVEL,
  MIN_FLYER_ZOOM_LEVEL,
  topAlignedPan,
} from "../flyer-gestures";
import { resolveOfferTiming } from "../offer-timing";
import { estimateQuickDealScore10, parseNormalizedUnit } from "../pricing";
import { analyzeProductAnatomy } from "../product-anatomy";
import { buildWeeklyPromosReport } from "../promos-engine";
import type { SnapshotDealRow } from "../db";
import type { FavoriteProduct, FlyerItem } from "../types";

function makeOffer(overrides: Partial<FlyerItem>): WatchOfferCandidate {
  const base: FlyerItem = {
    id: Math.floor(Math.random() * 100000),
    flyerId: 500,
    merchant: "Maxi",
    name: "Lait Natrel 2 % 2 L",
    brand: "Natrel",
    description: null,
    saleStory: null,
    price: 4.49,
    originalPrice: null,
    priceDisplay: "4,49\u00A0$",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: "https://example.com/item.jpg",
    validFrom: "2026-11-26T00:00:00Z",
    validTo: "2026-12-03T23:59:59Z",
    left: 0,
    right: 100,
    top: 100,
    bottom: 0,
    aisle: "Produits laitiers & œufs",
    normalizedKey: "lait_natrel_2l",
    unitInfo: null,
    discountPercent: null,
    ...overrides,
  };
  if (!base.unitInfo && base.price !== null) {
    base.unitInfo = parseNormalizedUnit(base.price, base.name, base.description, base.saleStory);
  }
  return {
    item: base,
    anatomy: analyzeProductAnatomy(base),
    timing: resolveOfferTiming(base, new Date("2026-11-28T12:00:00Z")),
    score10: estimateQuickDealScore10(base),
  };
}

describe("V4.1 Overhaul — Zoom 60%/25%, Settings, Favorite Personalization & Aubaines", () => {
  it("sets default flyer zoom to 60%, min zoom to 25%, max to 400%, and scrollTopOnPageChange=true", () => {
    assert.equal(MIN_FLYER_ZOOM_LEVEL, 0.25);
    assert.equal(MAX_FLYER_ZOOM_LEVEL, 4.0);
    assert.equal(DEFAULT_FLYER_START_ZOOM, 0.6);
    assert.equal(DEFAULT_FLYER_DEVICE_NAV_PREFS.defaultZoom, 0.6);
    assert.equal(DEFAULT_FLYER_DEVICE_NAV_PREFS.scrollTopOnPageChange, true);

    assert.equal(clampDefaultStartZoom(0.1), 0.25);
    assert.equal(clampDefaultStartZoom(0.6), 0.6);
    assert.equal(clampDefaultStartZoom(0.45), 0.45);
    assert.equal(clampDefaultStartZoom(3.5), 2.0);

    // Tall page at 60% zoom (1600 * 0.6 = 960px inside 700px viewport) aligns cleanly to top!
    assert.deepEqual(topAlignedPan(960, 700), { x: 0, y: 130 });
    // Page shorter than viewport at 35% zoom (1600 * 0.35 = 560px inside 700px) centers at y=0
    assert.deepEqual(topAlignedPan(560, 700), { x: 0, y: 0 });
  });

  it("normalizes all new V4.1 appearance customization settings cleanly", () => {
    const def = normalizeAppearance(undefined);
    assert.equal(def.autoOpenInspector, true);
    assert.equal(def.defaultRailCollapsed, false);
    assert.equal(def.defaultRightDockOpen, true);
    assert.equal(def.showExpiredOnFlyer, true);
    assert.equal(def.defaultTimingFilter, "active");
    assert.equal(def.defaultFavOfferSort, "unit");
    assert.equal(def.defaultPromosSort, "score");
    assert.equal(def.defaultCompareSort, "price");

    const custom = normalizeAppearance({
      ...DEFAULT_APPEARANCE,
      autoOpenInspector: false,
      defaultRailCollapsed: true,
      defaultTimingFilter: "all",
      defaultFavOfferSort: "per_container",
      defaultPromosSort: "discount",
      defaultCompareSort: "unit",
    });
    assert.equal(custom.autoOpenInspector, false);
    assert.equal(custom.defaultRailCollapsed, true);
    assert.equal(custom.defaultTimingFilter, "all");
    assert.equal(custom.defaultFavOfferSort, "per_container");
    assert.equal(custom.defaultPromosSort, "discount");
    assert.equal(custom.defaultCompareSort, "unit");
  });

  it("Broad dairy 'Lait' auto-excludes plant-based milks while keeping all dairy brands, and Precise mode filters to Natrel 2%", () => {
    assert.equal(isDairyMilkQuery("Lait"), true);
    assert.equal(isDairyMilkQuery("Lait 2 %"), true);
    assert.equal(isDairyMilkQuery("Lait d'avoine Silk"), false);
    assert.equal(isDairyMilkQuery("Lait d'amande"), false);

    const offers: WatchOfferCandidate[] = [
      makeOffer({ id: 1, merchant: "Maxi", name: "Lait Natrel 2 % 2 L", brand: "Natrel", price: 4.49 }),
      makeOffer({ id: 2, merchant: "Super C", name: "Lait Québon 3,25 % 2 L", brand: "Québon", price: 4.19 }),
      makeOffer({ id: 3, merchant: "IGA", name: "Lait Lactantia Sans lactose 2 % 2 L", brand: "Lactantia", price: 5.49 }),
      makeOffer({ id: 4, merchant: "Metro", name: "Boisson d'avoine Silk 1,89 L", brand: "Silk", price: 3.49 }),
      makeOffer({ id: 5, merchant: "Maxi", name: "Lait d'amande Earth's Own 1,75 L", brand: "Earth's Own", price: 3.29 }),
      makeOffer({ id: 6, merchant: "Super C", name: "Lait au chocolat Québon 2 L", brand: "Québon", price: 3.99 }),
    ];

    const generalMilkFav: FavoriteProduct = {
      id: "fav-lait",
      query: "Lait",
      label: "Lait",
      targetPrice: 4.49,
      preferredUnit: "item",
      createdAt: "2026-11-28T00:00:00Z",
    };

    assert.equal(isPlantBasedExcludedForFavorite(generalMilkFav), true);
    const generalFiltered = applyFavoriteProductFilters(offers, generalMilkFav);
    // Excludes Silk oat & Earth's Own almond automatically; keeps all 4 dairy milks
    assert.deepEqual(
      generalFiltered.map((o) => o.item.id),
      [1, 2, 3, 6]
    );

    // Exclude chocolate milk too in General mode
    const noChocFav: FavoriteProduct = {
      ...generalMilkFav,
      filters: { scope: "general", excludeTerms: ["chocolat"] },
    };
    assert.deepEqual(
      applyFavoriteProductFilters(offers, noChocFav).map((o) => o.item.id),
      [1, 2, 3]
    );

    // Switch to Precise mode: only Natrel + 2 %
    const preciseFav: FavoriteProduct = {
      ...generalMilkFav,
      filters: {
        scope: "precise",
        brands: ["Natrel"],
        includeVariants: ["fat_2"],
      },
    };
    assert.deepEqual(
      applyFavoriteProductFilters(offers, preciseFav).map((o) => o.item.id),
      [1]
    );

    // Dynamic facet discovery finds brands + fat% + sans_lactose
    const facets = extractAvailableOfferFacets(offers);
    assert.ok(facets.brands.some((b) => b.value === "Natrel"));
    assert.ok(facets.variants.some((v) => v.id === "fat_2"));
    assert.ok(facets.variants.some((v) => v.id === "sans_lactose"));
    assert.ok(getSmartExclusionPresets("Lait").some((p) => p.isPlantBasedToggle));
    assert.ok(summarizeFavoriteFilters(preciseFav).some((p) => p.includes("Natrel")));
  });

  it("sorts Red Bull multi-store offers accurately by per_container ($/can.), unit ($/100ml), price, score, and discount", () => {
    const rbOffers: WatchOfferCandidate[] = [
      makeOffer({
        id: 10,
        merchant: "Pharmaprix",
        name: "Boisson énergisante Red Bull 250 ml",
        brand: "Red Bull",
        aisle: "Boissons",
        price: 2.49,
        originalPrice: 3.29,
        discountPercent: 24,
      }),
      makeOffer({
        id: 11,
        merchant: "Maxi",
        name: "Red Bull 4 x 250 ml",
        brand: "Red Bull",
        aisle: "Boissons",
        price: 7.49, // 1.87 $/can., 0.75 $/100ml
        originalPrice: 10.99,
        discountPercent: 32,
      }),
      makeOffer({
        id: 12,
        merchant: "Super C",
        name: "Red Bull 12 x 250 ml",
        brand: "Red Bull",
        aisle: "Boissons",
        price: 19.99, // 1.67 $/can., 0.67 $/100ml
        originalPrice: 28.99,
        discountPercent: 31,
      }),
    ];

    const byPrice = sortFavoriteOffers(rbOffers, "price");
    assert.equal(byPrice[0].item.id, 10); // $2.49 lowest sticker price

    const byCan = sortFavoriteOffers(rbOffers, "per_container");
    assert.equal(byCan[0].item.id, 12); // $1.67/can. beats $1.87/can. and $2.49/can.

    const byUnit = sortFavoriteOffers(rbOffers, "unit");
    assert.equal(byUnit[0].item.id, 12); // $0.67/100ml cheapest

    const byDiscount = sortFavoriteOffers(rbOffers, "discount");
    assert.equal(byDiscount[0].item.id, 11); // 32% beats 31% and 24%
  });

  it("curates rich Aubaines deals (excluding non-food, recognizing Quebec staples without originalPrice, populating beveragesSnacksHits)", () => {
    const makeSnap = (overrides: Partial<SnapshotDealRow>): SnapshotDealRow => ({
      flyer_id: 200,
      flyer_item_id: Math.floor(Math.random() * 1000000),
      merchant_id: 10,
      merchant_name: "Maxi",
      product_name: "Côtelettes de porc fraîches",
      normalized_key: "porc_1",
      brand: null,
      aisle: "Viandes & poissons",
      price: 2.49,
      original_price: null,
      per_100g: 0.55,
      per_lb: 2.49,
      per_100ml: null,
      unit_badge: "2,49\u00A0$/lb",
      sale_story: "Prix choc",
      cutout_image_url: "https://example.com/a.jpg",
      valid_from: "2026-11-26T00:00:00Z",
      valid_to: "2026-12-03T23:59:59Z",
      ...overrides,
    });

    const rows: SnapshotDealRow[] = [
      // Non-food item MUST be excluded even with massive 60% discount!
      makeSnap({
        flyer_item_id: 901,
        merchant_name: "Canadian Tire",
        product_name: "Perceuse sans fil 20V DeWalt",
        normalized_key: "perceuse_dewalt",
        aisle: "Autres",
        price: 19.99,
        original_price: 49.99,
      }),
      // Front-page staples WITHOUT original_price must still score >= 8.0 and shine!
      makeSnap({
        flyer_item_id: 101,
        merchant_name: "Maxi",
        product_name: "Côtelettes de porc fraîches 2,49 $/lb",
        normalized_key: "porc_maxi",
        price: 2.49,
        per_lb: 2.49,
      }),
      makeSnap({
        flyer_item_id: 102,
        merchant_name: "Super C",
        product_name: "Boisson énergisante Red Bull 4 x 250 ml",
        normalized_key: "red_bull_4pk",
        aisle: "Boissons",
        price: 6.99,
        per_lb: null,
        per_100g: null,
        per_100ml: 0.7,
        unit_badge: "0,70\u00A0$/100ml",
      }),
      makeSnap({
        flyer_item_id: 103,
        merchant_name: "IGA",
        product_name: "Lait Natrel 2 % 2 L",
        normalized_key: "lait_natrel",
        aisle: "Produits laitiers & œufs",
        price: 3.99,
        per_lb: null,
        per_100g: null,
        per_100ml: 0.2,
        unit_badge: "0,20\u00A0$/100ml",
      }),
      makeSnap({
        flyer_item_id: 104,
        merchant_name: "Metro",
        product_name: "Croustilles Doritos 235 g",
        normalized_key: "doritos_235g",
        aisle: "Garde-manger",
        price: 2.49,
        per_lb: null,
        per_100g: 1.06,
        unit_badge: "1,06\u00A0$/100g",
      }),
      makeSnap({
        flyer_item_id: 105,
        merchant_name: "Adonis",
        product_name: "Avocats Hass frais sac",
        normalized_key: "avocats_hass",
        aisle: "Fruits & légumes",
        price: 1.49,
        per_lb: null,
        per_100g: null,
        unit_badge: null,
      }),
    ];

    const report = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: false,
      backend: "supabase",
      activeRows: rows,
      historyByKey: new Map(),
      nowDate: new Date("2026-11-28T12:00:00Z"),
    });

    assert.equal(
      report.biggestSurprises.some((d) => d.id === 901),
      false,
      "Non-food Canadian Tire drill must never appear in Aubaines"
    );
    assert.equal(report.stats.totalAnalyzed, 5);
    assert.ok(report.biggestSurprises.length >= 5);
    assert.ok(
      (report.beveragesSnacksHits ?? []).some((d) => d.id === 102),
      "Red Bull 4-pack should appear in Boissons & collations"
    );
    assert.ok(
      (report.beveragesSnacksHits ?? []).some((d) => d.id === 104),
      "Doritos chips should appear in Boissons & collations"
    );
    const redBull = report.biggestSurprises.find((d) => d.id === 102);
    assert.ok(redBull && redBull.quickScore10 >= 8.2);
  });
});
