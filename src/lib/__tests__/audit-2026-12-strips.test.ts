import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RecordHistoryPoint, SnapshotDealRow } from "../db";
import { mergeItemWithDetail, resolveItemPricing, type EnrichedItemDetail } from "../flipp";
import type { OfferPricingInput } from "../offer-pricing";
import type { FlyerItem } from "../types";
import {
  makeOfferRefresher,
  recordCandidateFromSnapshot,
  selectTopDeals,
  selectWeeklyRecords,
  topDealFromSnapshot,
} from "../weekly-strips";

/**
 * Audit du 7 déc. 2026 — §4.2, §4.3, §4.4, §4.6 « partout » : les bandeaux « Vedettes de la semaine »
 * et « Records » partaient des prix enregistrés en base (liste du circulaire, sans détail Flipp).
 * Ils montraient le beurre Metro à 4,44 $ sans dire « membre », le jarret Mayrand à -83 % (régulier
 * au kilo pris pour un régulier à la livre) et les framboises Pasquier à 5,00 $ au lieu de « 3 pour 5 $ ».
 * Détails Flipp RÉELS (`/flipp/items/{id}`, H2X1Y4, semaine du 3 au 9 déc. 2026).
 */
const NB = "\u00a0";

function row(over: Partial<SnapshotDealRow>): SnapshotDealRow {
  return {
    flyer_id: 8250367,
    flyer_item_id: 1,
    merchant_id: null,
    merchant_name: "Metro",
    product_name: "PRODUIT",
    normalized_key: "produit",
    brand: null,
    aisle: null,
    price: 1,
    original_price: null,
    per_100g: null,
    per_lb: null,
    per_100ml: null,
    unit_badge: null,
    sale_story: null,
    cutout_image_url: null,
    valid_from: "2026-12-03T00:00:00-05:00",
    valid_to: "2099-12-09T23:59:59-05:00",
    ...over,
  };
}

function detailFor(id: number, input: OfferPricingInput): EnrichedItemDetail {
  return {
    id,
    name: input.name,
    brand: null,
    description: input.description ?? null,
    disclaimerText: input.disclaimerText ?? null,
    saleStory: input.saleStory ?? null,
    prePriceText: input.prePriceText ?? null,
    postPriceText: input.postPriceText ?? null,
    dollarsOff: input.dollarsOff ?? null,
    percentOff: input.percentOff ?? null,
    ...resolveItemPricing(input),
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    unitInfo: null,
    dietaryTags: [],
    loyaltyInfo: null,
    shrinkflation: null,
    trapWarnings: [],
    storeUrl: null,
    storeUrlLabel: null,
    isDirectStoreLink: false,
    inStoreOnly: false,
  };
}

const METRO_BUTTER_ID = 1059252608;
const MAYRAND_HOCK_ID = 1057000001;
const PASQUIER_RASPBERRY_ID = 1057361897;

const DETAILS = new Map<number, EnrichedItemDetail>([
  [
    METRO_BUTTER_ID,
    detailFor(METRO_BUTTER_ID, {
      name: "BEURRE SELECTION | SELECTION BUTTER",
      merchant: "Metro",
      rawPrice: "4.44",
      prePriceText: "prix membre",
      description: "454 g, Mieux‑être biologique,\nNatrel sans lactose, 250 g,\nchoix varié",
      disclaimerText: "prix spécial 4.99",
      rawOriginalPrice: "6.49",
      dollarsOff: 2.05,
      percentOff: 32,
    }),
  ],
  [
    MAYRAND_HOCK_ID,
    detailFor(MAYRAND_HOCK_ID, {
      name: "Jarret de porc avec couenne",
      merchant: "Mayrand",
      rawPrice: "0.89",
      postPriceText: "/lb 2,40$/lb",
      description: "Congelé\n\n1,96$/kg",
      saleStory: "62% de rabais",
      dollarsOff: 4.4,
      percentOff: 83,
    }),
  ],
  [
    PASQUIER_RASPBERRY_ID,
    detailFor(PASQUIER_RASPBERRY_ID, {
      name: "Framboises",
      merchant: "Pasquier",
      rawPrice: "5.0",
      prePriceText: "3 POUR",
      description: "Pr.: É.-U. Mexique\n1/2 chopine",
    }),
  ],
]);

/** Relecteur hors ligne : la même fusion que `enrichItemsWithDetails`, avec les détails ci-dessus. */
function offlineRefresher(seen?: number[]): ReturnType<typeof makeOfferRefresher> {
  return makeOfferRefresher(async (items: FlyerItem[]) => {
    seen?.push(...items.map((it) => it.id));
    return items.map((it) => {
      const detail = DETAILS.get(it.id);
      return detail ? mergeItemWithDetail(it, detail) : it;
    });
  });
}

// Lignes telles qu'enregistrées depuis la LISTE du circulaire (prix brut, régulier = prix + rabais $).
const butterRow = row({
  flyer_item_id: METRO_BUTTER_ID,
  product_name: "BEURRE SELECTION | SELECTION BUTTER",
  normalized_key: "beurre selection",
  aisle: "Produits laitiers & œufs",
  price: 4.44,
  original_price: 6.49,
});
const hockRow = row({
  flyer_id: 8251000,
  flyer_item_id: MAYRAND_HOCK_ID,
  merchant_name: "Mayrand",
  product_name: "Jarret de porc avec couenne",
  normalized_key: "jarret porc couenne",
  aisle: "Viandes & poissons",
  price: 0.89,
  original_price: 5.29,
});
const raspberryRow = row({
  flyer_id: 8252000,
  flyer_item_id: PASQUIER_RASPBERRY_ID,
  merchant_name: "Pasquier",
  product_name: "Framboises",
  normalized_key: "framboises",
  aisle: "Fruits & légumes",
  price: 5,
});

describe("Audit §4 partout — bandeau « Vedettes de la semaine »", () => {
  it("le beurre Metro dit « 4,44 $ (membre) / 4,99 $ » comme la carte du circulaire", async () => {
    const deals = await selectTopDeals([butterRow, hockRow, raspberryRow].map(topDealFromSnapshot), 24, offlineRefresher());
    const butter = deals.find((d) => d.id === METRO_BUTTER_ID);
    assert.ok(butter);
    assert.equal(butter.priceDisplay, `4,44${NB}$ (membre) / 4,99${NB}$ sans carte`);
    assert.deepEqual(butter.memberPricing, { programLabel: "membre", nonMemberPrice: 4.99 });
    assert.ok(butter.trapWarnings?.some((w) => w.type === "member_only"));
  });

  it("le jarret Mayrand affiche -62 % et 0,89 $/lb (jamais -83 %)", async () => {
    const before = topDealFromSnapshot(hockRow);
    assert.equal(before.discountPercent, 83, "la base seule donnait -83 %");
    const deals = await selectTopDeals([butterRow, hockRow, raspberryRow].map(topDealFromSnapshot), 24, offlineRefresher());
    const hock = deals.find((d) => d.id === MAYRAND_HOCK_ID);
    assert.ok(hock);
    assert.equal(hock.discountPercent, 62);
    assert.equal(hock.originalPrice, 2.4);
    assert.equal(hock.priceDisplay, `0,89${NB}$/lb`);
  });

  it("les framboises Pasquier disent « 1,67 $/unité (3 pour 5 $) »", async () => {
    const deals = await selectTopDeals([butterRow, hockRow, raspberryRow].map(topDealFromSnapshot), 24, offlineRefresher());
    const raspberries = deals.find((d) => d.id === PASQUIER_RASPBERRY_ID);
    assert.ok(raspberries);
    assert.equal(raspberries.price, 1.67);
    assert.equal(raspberries.priceDisplay, `1,67${NB}$/unité (3 pour 5${NB}$)`);
  });

  it("seules les 2 × N premières offres sont relues (pas tout le lot)", async () => {
    const rows = Array.from({ length: 30 }, (_, i) =>
      row({
        flyer_item_id: 2000 + i,
        product_name: `Pommes Cortland ${i}`,
        normalized_key: `pommes cortland ${i}`,
        aisle: "Fruits & légumes",
        price: 2 + i / 10,
        original_price: 4,
      })
    );
    const seen: number[] = [];
    const deals = await selectTopDeals(rows.map(topDealFromSnapshot), 5, offlineRefresher(seen));
    assert.equal(deals.length, 5);
    assert.equal(seen.length, 10);
  });
});

describe("Audit §4 partout — bandeau « Records de la semaine »", () => {
  const history = new Map<string, RecordHistoryPoint[]>([
    [
      "beurre selection",
      [
        { normalized_key: "beurre selection", product_name: "BEURRE SELECTION", merchant_name: "Metro", price: 5.99, observed_week: "2026-W46" },
        { normalized_key: "beurre selection", product_name: "BEURRE SELECTION", merchant_name: "Metro", price: 6.49, observed_week: "2026-W47" },
        { normalized_key: "beurre selection", product_name: "BEURRE SELECTION", merchant_name: "Metro", price: 4.44, observed_week: "2026-W49" },
      ],
    ],
  ]);

  it("un plus bas au prix membre porte sa condition et l'avertissement « Carte membre »", async () => {
    const pool = [butterRow, hockRow, raspberryRow].map(recordCandidateFromSnapshot);
    const records = await selectWeeklyRecords(pool, history, offlineRefresher());
    const butter = records.historicalLows.find((r) => r.id === METRO_BUTTER_ID);
    assert.ok(butter, "le beurre reste un plus bas vérifié");
    assert.equal(butter.priceDisplay, `4,44${NB}$ (membre) / 4,99${NB}$ sans carte`);
    assert.ok(butter.trapWarnings?.some((w) => w.type === "member_only"));
  });

  it("un « rabais rare » affiche le rabais de la fiche (Mayrand -62 %), jamais celui de la base", async () => {
    // Régulier enregistré 2,20 $ : la base seule dirait « -60 % ».
    const fromDb = recordCandidateFromSnapshot({ ...hockRow, original_price: 2.2 });
    assert.equal(fromDb.discountPercent, 60);
    const records = await selectWeeklyRecords([fromDb], new Map(), offlineRefresher());
    const hock = records.rareDiscounts.find((r) => r.id === MAYRAND_HOCK_ID);
    assert.ok(hock);
    assert.equal(hock.recordLabel, "💎 Rabais rare -62 %");
    assert.equal(hock.discountPercent, 62);
    assert.equal(hock.priceDisplay, `0,89${NB}$/lb`);
  });

  it("une offre dont le détail rejette le prix sort du bandeau", async () => {
    const kimPhatId = 1058231868;
    const kimPhat = recordCandidateFromSnapshot(
      row({
        flyer_item_id: kimPhatId,
        merchant_name: "Kim Phat",
        product_name: "GALETTES À LA PÂTE DE HARICOT VERT",
        normalized_key: "galettes pate haricot vert",
        price: 3.99,
        original_price: 7.99,
      })
    );
    const rejected = detailFor(kimPhatId, {
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      merchant: "Kim Phat",
      rawPrice: "5088.00",
      prePriceText: "2 POUR",
      description: "KIM PHAT 6 MCX - 240 G 3,99/CH PANCAKES WITH GREEN BEANS",
    });
    const refresher = makeOfferRefresher(async (items) => items.map((it) => (it.id === kimPhatId ? mergeItemWithDetail(it, rejected) : it)));
    const records = await selectWeeklyRecords([kimPhat], new Map(), refresher);
    assert.equal(records.rareDiscounts.some((r) => r.id === kimPhatId), false);
    assert.equal(records.historicalLows.some((r) => r.id === kimPhatId), false);
  });
});
