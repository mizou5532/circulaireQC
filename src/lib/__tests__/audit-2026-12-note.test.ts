import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as analyticsGET } from "../../app/api/analytics/route";
import { resolveOfferVerdict } from "../analytics";
import { analyticsCacheKey, analyticsRequestParams } from "../analytics-request";
import { DEAL_TIER_VERDICT, dealTierFromScore10 } from "../deal-score";
import { offerPeekFromComparable, offerPeekToFlyerItem } from "../offer-navigation";
import { formatScore10, offerScore10 } from "../offer-score";
import {
  classifyAisle,
  formatPriceDisplay,
  inferStandardQuebecUnitInfo,
  parseNormalizedUnit,
} from "../pricing";
import { buildWeeklyPromosReport } from "../promos-engine";
import { comparePromoDealsByScore } from "../promos-view";
import type { ComparableOffer, FlyerItem, ProductAnalyticsResponse } from "../types";

/**
 * Audit déc. 2026 (§6.1) — UNE seule note /10 par offre : la même sur la carte, la fiche, l'inspecteur,
 * les Aubaines et le Comparer. Avant : la fiche recalculait une 2e note (poitrines Maxi 7,9 sur la carte,
 * 2,6 dans la fiche), la page 1 donnait un plancher de 7,9 inconnu du Comparer, et le tri « par note »
 * des Aubaines n'était pas appliqué au premier affichage.
 */

let nextId = 7_100_000;
function offer(
  name: string,
  price: number,
  extra: Partial<FlyerItem> & { postPriceText?: string | null } = {}
): FlyerItem {
  const id = extra.id ?? nextId++;
  const description = extra.description ?? null;
  const postPriceText = extra.postPriceText ?? null;
  const originalPrice = extra.originalPrice ?? null;
  const unitInfo =
    parseNormalizedUnit(price, name, description, postPriceText) ??
    inferStandardQuebecUnitInfo(price, name, description, postPriceText, null);
  return {
    id,
    flyerId: 8_300_000,
    merchant: "Maxi",
    name,
    brand: null,
    description,
    saleStory: null,
    price,
    originalPrice,
    priceDisplay: formatPriceDisplay(price, null, postPriceText),
    prePriceText: null,
    postPriceText,
    cutoutImageUrl: null,
    validFrom: "2026-12-03T00:00:00Z",
    validTo: "2026-12-09T23:59:59Z",
    left: 0,
    right: 10,
    top: 10,
    bottom: 0,
    pageNumber: extra.pageNumber ?? 2,
    aisle: classifyAisle(name, description),
    normalizedKey: `note_${id}`,
    unitInfo,
    discountPercent:
      originalPrice !== null && originalPrice > price
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : null,
    ...extra,
  } as FlyerItem;
}

/** 20 offres variées (viandes au /lb, fruits, laitiers, épicerie, surgelés ; page 1 et pages intérieures). */
const SAMPLE: FlyerItem[] = [
  offer("Poitrines de poulet désossées", 4.44, { originalPrice: 9.99, postPriceText: "/lb", pageNumber: 1 }),
  offer("Clémentines sac de 2 lb", 3.99, { pageNumber: 1 }),
  offer("Pommes Cortland sac de 3 lb", 2.99, { originalPrice: 5.49 }),
  offer("Farine Robin Hood 10 kg", 9.99, { originalPrice: 19.99, merchant: "IGA" }),
  offer("Pain tranché 675 g", 2.5, { originalPrice: 4.29, merchant: "Super C" }),
  offer("Lait 2 % 4 L", 5.99, { merchant: "Super C" }),
  offer("Beurre Lactantia 454 g", 4.97),
  offer("Bacon fumé 375 g", 3.99, { pageNumber: 1 }),
  offer("Œufs gros 12", 3.49, { originalPrice: 4.79, merchant: "Metro" }),
  offer("Fromage cheddar fort 400 g", 5.99, { originalPrice: 8.99 }),
  offer("Bœuf haché mi-maigre", 3.99, { postPriceText: "/lb", pageNumber: 1 }),
  offer("Café moulu 925 g", 12.99, { originalPrice: 19.99 }),
  offer("Pâtes alimentaires 900 g", 1.49, { originalPrice: 2.99 }),
  offer("Saumon de l'Atlantique en filets", 9.99, { postPriceText: "/lb" }),
  offer("Fraises 1 lb", 1.99, { originalPrice: 4.99, pageNumber: 1 }),
  offer("Yogourt grec 650 g", 2.99, { originalPrice: 5.49 }),
  offer("Biscuits au chocolat 300 g", 4.99),
  offer("Sauce tomate 680 ml", 2.79, { originalPrice: 2.99 }),
  offer("Pizza surgelée 850 g", 4.99, { originalPrice: 8.99, pageNumber: 1 }),
  offer("Jus d'orange 1,54 L", 3.99, { originalPrice: 4.29 }),
];

describe("Audit déc. 2026 (§6.1) — une seule note par offre", () => {
  const realFetch = globalThis.fetch;
  const requested: string[] = [];
  before(() => {
    // Aucun appel réseau : Flipp, le détail des offres et Statistique Canada répondent « rien ».
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      if (url.includes("/items/search")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = realFetch;
  });

  it("échantillon de 20 offres : note de la carte = note de la fiche, 20 sur 20 (par la vraie route)", async () => {
    const tiers = new Set<string>();
    let equal = 0;
    for (const it of SAMPLE) {
      const card = offerScore10(it);
      const params = analyticsRequestParams(it, "H2X1Y4", "90d");
      const res = await analyticsGET(
        new NextRequest(`http://localhost/api/analytics?${params.toString()}`)
      );
      assert.equal(res.status, 200, it.name);
      const fiche = (await res.json()) as ProductAnalyticsResponse;
      assert.equal(fiche.dealScore10, card, `${it.name} : carte ${card}, fiche ${fiche.dealScore10}`);
      assert.equal(fiche.dealScore, Math.round(card * 10));
      assert.equal(fiche.verdict, DEAL_TIER_VERDICT[dealTierFromScore10(card)], it.name);
      tiers.add(dealTierFromScore10(card));
      if (fiche.dealScore10 === card) equal += 1;
    }
    assert.equal(equal, 20);
    // L'échantillon couvre plusieurs paliers (pas seulement des notes hautes).
    assert.ok(tiers.size >= 2, `paliers couverts : ${[...tiers].join(", ")}`);
    assert.ok(requested.every((u) => !u.includes("circulaire-qc.vercel.app")), "jamais la production");
  });

  it("la fiche, l'inspecteur et les favoris envoient la même demande : itemId (pas flyerItemId) et la note", () => {
    const it = SAMPLE[0];
    const params = analyticsRequestParams(it, "H2X1Y4", "90d");
    assert.equal(params.get("itemId"), String(it.id));
    assert.equal(params.get("flyerItemId"), null);
    assert.equal(params.get("score10"), String(offerScore10(it)));
    assert.equal(params.get("originalPrice"), String(it.originalPrice));
    // Nouvelle clé de cache : les anciennes réponses (2e note) ne sont jamais réutilisées.
    assert.equal(analyticsCacheKey(it.id, "H2X1Y4", "90d"), `analytics:v4:${it.id}:H2X1Y4:90d`);
  });

  it("une note hors limites envoyée à la route est ignorée : la fiche la recalcule avec la même fonction", async () => {
    const it = SAMPLE[6];
    const params = analyticsRequestParams(it, "H2X1Y4", "90d");
    params.set("score10", "42");
    const res = await analyticsGET(new NextRequest(`http://localhost/api/analytics?${params.toString()}`));
    const fiche = (await res.json()) as ProductAnalyticsResponse;
    assert.ok(fiche.dealScore10 >= 1 && fiche.dealScore10 <= 9.9, String(fiche.dealScore10));
  });
});

describe("Audit déc. 2026 (§6.1) — la note ne dépend pas de la page ni de l'écran", () => {
  it("la même offre en page 1 (circulaire) et sans page (Comparer) a la même note", () => {
    for (const it of SAMPLE) {
      const onFlyerPage1: FlyerItem = { ...it, pageNumber: 1 };
      const inCompare: FlyerItem = { ...it, pageNumber: null as unknown as number };
      const flyerCard = offerScore10(onFlyerPage1);
      const compareCard = offerScore10(inCompare);
      assert.equal(flyerCard, compareCard, it.name);
    }
  });

  it("une offre « ailleurs » ouverte en aperçu garde la note de sa propre carte", () => {
    // Offre complète : 3 000 points PC Optimum (3 $) comptent dans sa note.
    const full = offer("Biscuits au chocolat 300 g", 4.99, {
      merchant: "Provigo",
      loyaltyInfo: { program: "pc_optimum", programLabel: "PC Optimum", points: 3000, dollarValue: 3, netPrice: 1.99 },
    });
    const comparable = {
      id: full.id,
      flyerId: full.flyerId,
      merchant: full.merchant,
      merchantLogo: null,
      name: full.name,
      brand: null,
      price: full.price,
      originalPrice: null,
      priceDisplay: full.priceDisplay,
      saleStory: null,
      cutoutImageUrl: null,
      validFrom: full.validFrom,
      validTo: full.validTo,
      unitInfo: full.unitInfo,
      formatLabel: null,
      formatDiffers: false,
      savingsVsCurrent: null,
      isCheaper: false,
      isExactMatch: true,
      isSameBrand: true,
      isRebateOnly: false,
      storeUrl: null,
      dietaryTags: [],
      loyaltyInfo: full.loyaltyInfo,
      score10: offerScore10(full), // la note calculée par le serveur sur l'offre complète
    } as unknown as ComparableOffer;
    const peek = offerPeekFromComparable(comparable);
    const reduced = offerPeekToFlyerItem(peek); // l'aperçu ne garde pas les points
    assert.notEqual(offerScore10(reduced), offerScore10(full), "sans la note transportée, l'aperçu se tromperait");
    assert.equal(offerScore10({ ...reduced, quickScore10: peek.score10 ?? null }), offerScore10(full));
  });

  it("la note s'écrit à la québécoise : 7,9", () => {
    assert.equal(formatScore10(7.9), "7,9");
    assert.equal(formatScore10(10), "10,0");
  });
});

describe("Audit déc. 2026 (§6.1) — verdict et résumé de la fiche tirés de la note de la carte", () => {
  it("Lactantia 9,2/10 sur la carte, plus cher que Bonichoix : la fiche dit 9,2 et l'écart en mots", () => {
    const r = resolveOfferVerdict({
      score10: 9.2,
      computeScore10: () => {
        throw new Error("ne doit pas recalculer : la note de la carte est fournie");
      },
      isRebateOnly: false,
      price: 4.97,
      regularPrice: null,
      percentVsRegular: null,
      statcanLatestPrice: null,
      cheapestComparable: {
        merchant: "Marché Bonichoix",
        price: 3.99,
        priceDisplay: "3,99 $",
        savingsVsCurrent: 0.98,
        unitInfo: null,
      },
      hasAnyFormatDiff: false,
      unitBadge: "1,09 $/100g",
    });
    assert.equal(r.dealScore10, 9.2);
    assert.equal(r.verdict, "Aubaine exceptionnelle");
    assert.match(r.verdictSummary, /moins cher chez Marché Bonichoix/);
  });

  it("sans note fournie, la fiche calcule avec la même fonction que la carte", () => {
    const r = resolveOfferVerdict({
      score10: null,
      computeScore10: () => 5.4,
      isRebateOnly: false,
      price: 4.99,
      regularPrice: null,
      percentVsRegular: null,
      statcanLatestPrice: null,
      cheapestComparable: null,
      hasAnyFormatDiff: false,
      unitBadge: null,
    });
    assert.equal(r.dealScore10, 5.4);
    assert.equal(r.verdict, "Prix courant en spécial");
  });

  it("rabais par paquet (sans prix fixe) : 5,0, comme sur la carte", () => {
    const rebate = offer("Poulet entier frais", 0, { isRebateOnly: true, price: null } as Partial<FlyerItem>);
    const r = resolveOfferVerdict({
      score10: offerScore10(rebate),
      computeScore10: () => 0,
      isRebateOnly: true,
      price: null,
      regularPrice: null,
      percentVsRegular: null,
      statcanLatestPrice: null,
      cheapestComparable: null,
      hasAnyFormatDiff: false,
      unitBadge: null,
    });
    assert.equal(offerScore10(rebate), 5);
    assert.equal(r.dealScore10, 5);
  });

  it("paliers inchangés : 8,5 exceptionnelle, 6,6 très bon prix, 4,8 prix courant, en dessous peu avantageux", () => {
    assert.equal(dealTierFromScore10(8.5), "exceptional");
    assert.equal(dealTierFromScore10(8.4), "very_good");
    assert.equal(dealTierFromScore10(6.6), "very_good");
    assert.equal(dealTierFromScore10(6.5), "regular");
    assert.equal(dealTierFromScore10(4.8), "regular");
    assert.equal(dealTierFromScore10(4.7), "weak");
  });
});

describe("Audit déc. 2026 (§6.1) — Aubaines : tri « par note » et vedettes de la page 1", () => {
  it("le tri « par note » met la plus haute note en premier, avec un départage stable", () => {
    const deals = [
      { quickScore10: 9.2, surpriseScore: 80, discountPercent: 30, price: 3.99, normalizedKey: "a", merchant: "IGA", id: 1 },
      { quickScore10: 9.8, surpriseScore: 70, discountPercent: 50, price: 1.99, normalizedKey: "b", merchant: "Maxi", id: 2 },
      { quickScore10: 9.8, surpriseScore: 90, discountPercent: 40, price: 2.99, normalizedKey: "c", merchant: "Metro", id: 3 },
      { quickScore10: 7.1, surpriseScore: 99, discountPercent: 60, price: 0.99, normalizedKey: "d", merchant: "Super C", id: 4 },
    ];
    const sorted = [...deals].sort(comparePromoDealsByScore).map((d) => d.id);
    assert.deepEqual(sorted, [3, 2, 1, 4]);
    // Même lot dans un autre ordre = même résultat.
    assert.deepEqual([...deals].reverse().sort(comparePromoDealsByScore).map((d) => d.id), sorted);
  });

  it("la note des Aubaines = la note de la carte, et un spécial de page 1 reste une vedette", () => {
    // Note modeste (aucun rabais, prix ordinaire) mais en couverture du circulaire.
    const cover = offer("Biscuits au chocolat 300 g", 4.99, { pageNumber: 1, merchant: "Maxi" });
    const inside = [
      offer("Pommes Cortland sac de 3 lb", 2.99, { originalPrice: 5.49, merchant: "Maxi", pageNumber: 3 }),
      offer("Fraises 1 lb", 1.99, { originalPrice: 4.99, merchant: "Maxi", pageNumber: 2 }),
    ];
    assert.ok(offerScore10(cover) < 7.2, `note de départ : ${offerScore10(cover)}`);
    const report = buildWeeklyPromosReport({
      postalCode: "H2X1Y4",
      halalOnly: false,
      backend: "sqlite",
      activeRows: [],
      liveItems: [cover, ...inside],
      historyByKey: new Map(),
      nowDate: new Date("2026-12-04T15:00:00Z"),
    });
    const catalog = report.allGreatDeals ?? [];
    const coverDeal = catalog.find((d) => d.id === cover.id);
    assert.ok(coverDeal, "le spécial de la page 1 reste dans les Aubaines");
    assert.equal(coverDeal?.quickScore10, offerScore10(cover), "même note que sur la carte");
    assert.equal(coverDeal?.surpriseTag, "⭐ Vedette Page 1");
    for (const it of inside) {
      assert.equal(catalog.find((d) => d.id === it.id)?.quickScore10, offerScore10(it), it.name);
    }
  });
});
