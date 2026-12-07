import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PromoDealItem, WeeklyPromosResponse } from "../promos-engine";
import {
  buildBannerDuel,
  countPromosByBanner,
  countPromosByTiming,
  filterPromosReport,
  matchesPromoTiming,
} from "../promos-view";

/** Mercredi 9 déc. 2026, 12 h (heure de Montréal) : les circulaires de jeudi sont déjà publiés. */
const NOW = new Date("2026-12-09T17:00:00Z");
const ACTIVE = { validFrom: "2026-12-03T00:00:00-05:00", validTo: "2026-12-09T23:59:59-05:00" };
const UPCOMING = { validFrom: "2026-12-10T00:00:00-05:00", validTo: "2026-12-16T23:59:59-05:00" };
const EXPIRED = { validFrom: "2026-11-26T00:00:00-05:00", validTo: "2026-12-02T23:59:59-05:00" };

let nextId = 1;
function deal(overrides: Partial<PromoDealItem>): PromoDealItem {
  const id = nextId++;
  return {
    id,
    flyerId: 100,
    merchant: "Maxi",
    merchantLogo: null,
    name: `Produit ${id}`,
    brand: null,
    description: null,
    saleStory: null,
    price: 3.99,
    originalPrice: 5.99,
    priceDisplay: "3,99 $",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    ...ACTIVE,
    left: 0,
    right: 1,
    top: 1,
    bottom: 0,
    aisle: "Garde-manger",
    normalizedKey: `produit_${id}`,
    unitInfo: null,
    discountPercent: 33,
    dietaryTags: [],
    trapWarnings: [],
    quickScore10: 8,
    surpriseScore: 70,
    surpriseTag: "Note 8/10",
    surpriseReason: "Bon rabais",
    isHistoricalLow: false,
    historicalMin: null,
    historicalMedian: null,
    historicalWeeksCount: 0,
    seasonBadge: null,
    isFlashOffer: false,
    ...overrides,
  };
}

function report(catalog: PromoDealItem[]): WeeklyPromosResponse {
  return {
    postalCode: "H2X1Y4",
    halalOnly: false,
    noTrapsOnly: false,
    generatedAt: NOW.toISOString(),
    backend: "sqlite",
    headline: "",
    stats: {
      totalAnalyzed: catalog.length + 10,
      greatDealsCount: catalog.length,
      historicalLowsCount: 0,
      maxDiscountPercent: 60,
      bannersCount: 3,
    },
    biggestSurprises: catalog.slice(0, 4),
    proteinShocks: catalog.filter((i) => i.aisle === "Viandes & poissons"),
    produceSurprises: catalog.filter((i) => i.aisle === "Fruits & légumes"),
    pantryDairyHits: catalog.filter((i) => i.aisle === "Produits laitiers & œufs"),
    beveragesSnacksHits: [],
    loyaltyAndFlash: catalog.filter((i) => Boolean(i.memberPricing)),
    bannerLeaderboard: buildBannerDuel(catalog),
    allGreatDeals: catalog,
  };
}

/** Données réelles de l'audit : beurre Metro (prix membre), framboises Pasquier (3 pour 5 $). */
const metroButter = deal({
  merchant: "Metro",
  name: "Beurre Lactantia 454 g",
  price: 4.44,
  priceDisplay: "4,44 $ (membre) / 4,99 $",
  memberPricing: { programLabel: "membre", nonMemberPrice: 4.99 },
  aisle: "Produits laitiers & œufs",
});
const pasquierRaspberries = deal({
  merchant: "Pasquier",
  name: "Framboises 170 g",
  price: 1.67,
  priceDisplay: "1,67 $/unité (3 pour 5 $)",
  multiBuy: { quantity: 3, total: 5, singlePrice: null },
  aisle: "Fruits & légumes",
});
const adonisHalalBeef = deal({
  merchant: "Adonis",
  name: "Bœuf haché extra-maigre halal",
  price: 4.99,
  dietaryTags: ["halal"],
  aisle: "Viandes & poissons",
});
const adonisNextWeek = deal({ merchant: "Adonis", ...UPCOMING, dietaryTags: ["halal"] });
const maxiNextWeek = deal({ merchant: "Maxi", ...UPCOMING });
const maxiExpired = deal({ merchant: "Maxi", ...EXPIRED });
const maxiPlain = deal({ merchant: "Maxi", name: "Riz basmati 2 kg" });
const unverifiedUnit = deal({ merchant: "Super C", unitPriceCheck: "a_verifier" });

const CATALOG = [
  metroButter,
  pasquierRaspberries,
  adonisHalalBeef,
  adonisNextWeek,
  maxiNextWeek,
  maxiExpired,
  maxiPlain,
  unverifiedUnit,
];

describe("Aubaines — compteurs cohérents (audit déc. 2026 §3.2)", () => {
  it("En cours + Semaine prochaine = Tous, et une offre expirée n'est comptée nulle part", () => {
    const counts = countPromosByTiming(CATALOG, NOW);
    assert.equal(counts.active, 5);
    assert.equal(counts.upcoming, 2);
    assert.equal(counts.all, counts.active + counts.upcoming);
    // « Tous » = exactement les cartes affichées sous le filtre « Tous ».
    const shownUnderAll = CATALOG.filter((i) => matchesPromoTiming(i, "all", NOW)).length;
    assert.equal(counts.all, shownUnderAll);
    assert.equal(CATALOG.filter((i) => matchesPromoTiming(i, "active", NOW)).length, counts.active);
  });

  it("toutes les enseignes ont leur pastille (aucune coupure à 12) et leur somme = le total", () => {
    const many: PromoDealItem[] = [];
    for (let b = 0; b < 15; b += 1) {
      for (let k = 0; k <= b % 3; k += 1) many.push(deal({ merchant: `Enseigne ${b}` }));
    }
    const pills = countPromosByBanner(many);
    assert.equal(pills.length, 15);
    assert.equal(
      pills.reduce((sum, p) => sum + p.count, 0),
      many.length
    );
  });

  it("Duel = filtre par enseigne, pour chaque bannière, et suit le filtre de validité", () => {
    for (const timing of ["active", "upcoming", "all"] as const) {
      const shown = CATALOG.filter((i) => matchesPromoTiming(i, timing, NOW));
      const duel = buildBannerDuel(shown);
      for (const row of duel) {
        const pill = shown.filter((i) => i.merchant === row.merchant).length;
        assert.equal(row.greatDealCount, pill, `${timing} · ${row.merchant}`);
      }
      assert.equal(
        duel.reduce((sum, r) => sum + r.greatDealCount, 0),
        shown.length
      );
    }
  });
});

describe("Aubaines — 🌙 Halal et « Sans pièges » sont de vrais filtres (§7.2, §7.3)", () => {
  const base = report(CATALOG);

  it("Halal : seulement les produits badgés halal, chaque compteur ≤ compteur sans Halal", () => {
    const halal = filterPromosReport(base, { halalOnly: true });
    assert.ok(halal.allGreatDeals!.length > 0);
    assert.ok(halal.allGreatDeals!.every((i) => (i.dietaryTags ?? []).includes("halal")));
    assert.ok(halal.allGreatDeals!.every((i) => base.allGreatDeals!.some((b) => b.id === i.id)));
    assert.ok(halal.stats.greatDealsCount <= base.stats.greatDealsCount);
    for (const list of [
      "biggestSurprises",
      "proteinShocks",
      "produceSurprises",
      "pantryDairyHits",
      "loyaltyAndFlash",
    ] as const) {
      assert.ok(halal[list].length <= base[list].length, list);
    }
    for (const row of halal.bannerLeaderboard) {
      const before = base.bannerLeaderboard.find((b) => b.merchant === row.merchant);
      assert.ok(before && row.greatDealCount <= before.greatDealCount, row.merchant);
    }
    const before = countPromosByTiming(base.allGreatDeals!, NOW);
    const after = countPromosByTiming(halal.allGreatDeals!, NOW);
    assert.ok(after.active <= before.active && after.upcoming <= before.upcoming && after.all <= before.all);
  });

  it("Sans pièges : le beurre Metro (prix membre) et les framboises Pasquier (3 pour 5 $) disparaissent", () => {
    const clean = filterPromosReport(base, { noTrapsOnly: true });
    const ids = new Set(clean.allGreatDeals!.map((i) => i.id));
    assert.equal(ids.has(metroButter.id), false);
    assert.equal(ids.has(pasquierRaspberries.id), false);
    assert.equal(ids.has(unverifiedUnit.id), false);
    assert.equal(ids.has(maxiPlain.id), true);
    assert.ok(clean.stats.greatDealsCount < base.stats.greatDealsCount);
    assert.equal(clean.loyaltyAndFlash.length, 0);
    assert.equal(clean.noTrapsOnly, true);
  });

  it("sans filtre actif, le rapport est rendu tel quel", () => {
    assert.equal(filterPromosReport(base, {}), base);
  });
});
