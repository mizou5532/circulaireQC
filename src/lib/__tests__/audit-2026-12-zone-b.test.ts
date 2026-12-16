import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  collapsePriceVariants,
  dedupeFlyerItems,
  displayedFlyerItems,
  priceVariantsLabel,
} from "../dedupe";
import {
  enrichItemsWithDetails,
  fetchFlyersByPostalCode,
  flippSearchTruncation,
} from "../flipp";
import { cacheHeadersFor } from "../http-cache";
import { selectTargetFlyers } from "../promos-targets";
import { keepHalalBadged } from "../query-relevance";
import { runSearch } from "../search-runner";
import type { FlyerItem, FlyerSummary, NormalizedUnitInfo } from "../types";

/**
 * Audit 16 déc. 2026 — Zone B (déterminisme & données) : un test par problème confirmé
 * (3.2, 4.B1–B4, 5.B1–B5, 5.B7–B9, 4.C2 serveur). Réseau simulé par un faux `fetch`.
 */

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function unitInfo(partial: Partial<NormalizedUnitInfo>): NormalizedUnitInfo {
  return {
    quantity: 0,
    rawUnit: "",
    per100g: null,
    perLb: null,
    per100ml: null,
    perUnit: null,
    displayBadge: null,
    secondaryBadge: null,
    ...partial,
  };
}

function item(partial: Partial<FlyerItem> & Pick<FlyerItem, "id" | "name" | "price">): FlyerItem {
  return {
    flyerId: 1,
    merchant: "Metro",
    brand: null,
    description: null,
    saleStory: null,
    originalPrice: null,
    priceDisplay: partial.price === null ? "Voir circulaire" : `${partial.price.toFixed(2).replace(".", ",")} $`,
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Garde-manger",
    normalizedKey: partial.name.toLowerCase(),
    unitInfo: null,
    discountPercent: null,
    ...partial,
  };
}

function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((x, i) =>
    permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])
  );
}

/* ------------------------------ 5.B8 — dedupe.ts ------------------------------ */

describe("5.B8 — clé de déduplication : la ponctuation devient une espace, pas rien", () => {
  it("« Pain-brun » et « Pain brun » sont le même article", () => {
    const out = dedupeFlyerItems([
      item({ id: 1, name: "Pain-brun", price: 2.99 }),
      item({ id: 2, name: "Pain brun", price: 2.99 }),
    ]);
    assert.equal(out.length, 1);
  });
});

/* --------------------------- 5.B4 — variantes de prix --------------------------- */

describe("5.B4 — collapsePriceVariants : le format de chaque variante est conservé", () => {
  const lot = [
    item({
      id: 1,
      name: "Fromage cheddar",
      price: 5.99,
      unitInfo: unitInfo({ quantity: 500, rawUnit: "g", formatSummary: "500 g" }),
    }),
    item({
      id: 2,
      name: "Fromage cheddar",
      price: 9.99,
      unitInfo: unitInfo({ quantity: 1000, rawUnit: "g", formatSummary: "1 kg" }),
    }),
    item({
      id: 3,
      name: "Fromage cheddar",
      price: 9.99,
      unitInfo: unitInfo({ quantity: 750, rawUnit: "g", formatSummary: "750 g" }),
    }),
  ];

  it("chaque variante gardée porte son format, même à prix égal", () => {
    const out = collapsePriceVariants(lot);
    assert.equal(out.length, 1);
    const formats = (out[0].priceVariants ?? []).map((v) => v.formatLabel).sort();
    assert.deepEqual(formats, ["1 kg", "750 g"]);
  });

  it("le libellé affiche le format de la variante", () => {
    const out = collapsePriceVariants(lot);
    const label = priceVariantsLabel(out[0].priceVariants) ?? "";
    assert.ok(label.includes("1 kg"), label);
    assert.ok(label.includes("750 g"), label);
  });
});

/* --------------------- 5.B1 — compteur affiché d'un circulaire --------------------- */

describe("5.B1 — displayedFlyerItems : même comptage que l'écran (dédup + variantes regroupées)", () => {
  it("un doublon et une variante de prix ne comptent qu'une carte", () => {
    const items = [
      item({ id: 1, name: "Pain", price: 2.99 }),
      item({ id: 2, name: "Pain", price: 2.99 }), // doublon strict
      item({ id: 3, name: "Pain", price: 3.49 }), // variante de prix
      item({ id: 4, name: "Lait", price: 5.99 }),
    ];
    assert.equal(displayedFlyerItems(items).length, 2);
    // Même définition que FlyerViewer : collapsePriceVariants(dedupeFlyerItems(...)).
    assert.equal(
      displayedFlyerItems(items).length,
      collapsePriceVariants(dedupeFlyerItems(items)).length
    );
  });
});

/* --------------------------- 5.B9 — troncature Flipp --------------------------- */

describe("5.B9 — à 150 articles sans facette exploitable, la coupure est signalée « possible »", () => {
  const items150 = Array.from({ length: 150 }, (_, i) => ({ id: i + 1 }));

  it("aucune facette → possiblement tronqué, pas « complet »", () => {
    assert.deepEqual(flippSearchTruncation({ items: items150 }), {
      shown: 150,
      total: 150,
      possible: true,
    });
  });

  it("facette qui confirme 150/150 → pas tronqué", () => {
    const facets = {
      filters: [{ key: "type", data: { values: [{ id: "flyer_items", count: 150 }] } }],
    };
    assert.equal(flippSearchTruncation({ items: items150, facets }), null);
  });

  it("facette qui confirme une coupure → tronqué certain, sans « possible »", () => {
    const facets = {
      filters: [{ key: "type", data: { values: [{ id: "flyer_items", count: 186 }] } }],
    };
    assert.deepEqual(flippSearchTruncation({ items: items150, facets }), { shown: 150, total: 186 });
  });
});

/* --------------------- 4.B3 — détail Flipp vide = échec compté --------------------- */

describe("4.B3 — enrichItemsWithDetails : un détail vide compte comme un échec", () => {
  it("fetchItemDetail → null fait passer failedCount à 1", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (/\/items\/\d+\?/.test(url)) return jsonResponse({}); // Flipp répond « rien »
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const res = await enrichItemsWithDetails(
        [item({ id: 501, name: "Produit introuvable", price: 3.99 })],
        "H4N1N1"
      );
      assert.equal(res.failedCount, 1);
      assert.equal(res.skippedCount, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("au-delà de maxItems, les offres sautées sont comptées dans skippedCount", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      const m = url.match(/\/items\/(\d+)\?/);
      if (m) {
        return jsonResponse({
          item: { id: Number(m[1]), merchant: "Metro", name: "Produit test", price: 3.99 },
        });
      }
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const res = await enrichItemsWithDetails(
        [
          item({ id: 601, name: "Produit A", price: 3.99 }),
          item({ id: 602, name: "Produit B", price: 3.99 }),
          item({ id: 603, name: "Produit C", price: 3.99 }),
        ],
        "H4N2N2",
        { maxItems: 2 }
      );
      assert.equal(res.failedCount, 0);
      assert.equal(res.skippedCount, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/* ------------- 4.B1 (flipp) + 5.B2 — ordre total et dédup des circulaires ------------- */

describe("4.B1/5.B2 — fetchFlyersByPostalCode : ordre total + fiches jumelles dédupliquées", () => {
  const rawFlyers = [
    { id: 105, merchant: "Jean Coutu", merchant_id: 7, name: "Circulaire A", valid_from: "2026-12-10T05:00:00-05:00", valid_to: "2026-12-16T23:59:59-05:00", available_from: "2026-12-09T05:00:00-05:00", categories: ["Groceries"] },
    { id: 103, merchant: "Jean Coutu", merchant_id: 7, name: "Circulaire B", valid_from: "2026-12-10T05:00:00-05:00", valid_to: "2026-12-16T23:59:59-05:00", available_from: "2026-12-09T05:00:00-05:00", categories: ["Groceries"] },
    { id: 104, merchant: "Jean Coutu", merchant_id: 7, name: "Circulaire C", valid_from: "2026-12-09T05:00:00-05:00", valid_to: "2026-12-15T23:59:59-05:00", available_from: "2026-12-08T05:00:00-05:00", categories: ["Groceries"] },
    { id: 106, merchant: "Jean Coutu", merchant_id: 7, name: "Circulaire B", valid_from: "2026-12-10T05:00:00-05:00", valid_to: "2026-12-16T23:59:59-05:00", available_from: "2026-12-09T05:00:00-05:00", categories: ["Groceries"] },
  ];
  let currentOrder = rawFlyers;

  it("les 24 ordres Flipp possibles donnent la même liste, sans la fiche jumelle", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([]);
      if (url.includes("/flyers?")) return jsonResponse({ refreshed_at: "2026-12-16T00:00:00Z", flyers: currentOrder });
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const orders = permutations(rawFlyers);
      for (let i = 0; i < orders.length; i++) {
        currentOrder = orders[i];
        const postal = `H${i % 10}X${Math.floor(i / 10) % 10}Y${Math.floor(i / 100) % 10}`;
        const payload = await fetchFlyersByPostalCode(postal, true);
        assert.deepEqual(
          payload.flyers.map((f) => f.id),
          [104, 103, 105],
          `ordre d'entrée n° ${i}`
        );
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/* ------------------- 4.B1 (promos) — sélection des cibles ------------------- */

describe("4.B1 — selectTargetFlyers : permuter l'entrée ne change pas les cibles", () => {
  const day = 86_400_000;
  const now = Date.now();
  const mk = (id: number, fromOffset: number, duration: number): FlyerSummary => ({
    id,
    merchant: "Maxi",
    merchantId: 1,
    merchantLogo: null,
    name: "Circulaire de la semaine",
    validFrom: new Date(now + fromOffset * day).toISOString(),
    validTo: new Date(now + (fromOffset + duration) * day).toISOString(),
    availableFrom: new Date(now + fromOffset * day).toISOString(),
    categories: ["Groceries"],
    thumbnailUrl: null,
    path: null,
    width: 0,
    height: 0,
    resolutions: [],
    postalCode: "H2X1Y4",
    status: "active",
    isMajorQuebecGrocery: true,
  });
  // Même bannière, même créneau : quota de 2. Départage attendu : validFrom, puis id.
  const lot = [mk(30, -3, 8), mk(20, -2, 7), mk(10, -2, 7)];

  it("les 6 permutations donnent les mêmes cibles, dans le même ordre", () => {
    for (const order of permutations(lot)) {
      assert.deepEqual(
        selectTargetFlyers(order).map((f) => f.id),
        [30, 10]
      );
    }
  });
});

/* ------------- 3.2 (CRITIQUE) — skippedCount ignoré par la recherche ------------- */

interface RawSearchFixture {
  id: number;
  flyer_item_id: number;
  flyer_id: number;
  merchant_id: number;
  merchant_name: string;
  merchant_logo: null;
  name: string;
  current_price: number;
  original_price: null;
  pre_price_text: null;
  post_price_text: null;
  sale_story: null;
  clean_image_url: null;
  valid_from: string;
  valid_to: string;
}

function rawSearchItem(id: number, name: string, merchant = "Metro", flyerId = 1): RawSearchFixture {
  return {
    id,
    flyer_item_id: id,
    flyer_id: flyerId,
    merchant_id: 1,
    merchant_name: merchant,
    merchant_logo: null,
    name,
    current_price: 5.99,
    original_price: null,
    pre_price_text: null,
    post_price_text: null,
    sale_story: null,
    clean_image_url: null,
    valid_from: "2026-12-10",
    valid_to: "2026-12-16",
  };
}

describe("3.2 — plus de 200 candidats : complete=false, incompleteCount>0, no-store", () => {
  it("recherche « lait » (4 requêtes × 150) : les offres sautées rendent le résultat incomplet", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([]);
      if (url.includes("/items/search")) {
        const q = new URL(url).searchParams.get("q") ?? "";
        const offset = q === "lait" ? 0 : q === "milk" ? 100_000 : q.includes("finement") ? 200_000 : 300_000;
        const items = Array.from({ length: 150 }, (_, i) =>
          rawSearchItem(offset + i + 1, `Lait 2% 4L numero ${offset + i + 1}`)
        );
        return jsonResponse({ items, facets: { filters: [] } });
      }
      const m = url.match(/\/items\/(\d+)\?/);
      if (m) {
        return jsonResponse({
          item: { id: Number(m[1]), merchant: "Metro", name: "Lait 2% 4L", price: 5.99 },
        });
      }
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const payload = await runSearch("lait", "", false, "H2X1Y4");
      assert.ok(payload.items.length > 200, `candidats reçus: ${payload.items.length}`);
      assert.equal(payload.complete, false);
      assert.ok(payload.incompleteCount > 0, `incompleteCount=${payload.incompleteCount}`);
      // La route répond cacheHeadersFor(payload.complete) : incomplet = jamais mis en cache.
      assert.equal(cacheHeadersFor(payload.complete)["Cache-Control"], "no-store");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/* ------------------- 4.C2 (serveur) — « X halal » tapé = « X » + filtre ------------------- */

describe("4.C2 — recherche tapée « poulet halal » = recherche « poulet » filtrée par le prédicat halal", () => {
  const baseItems = [
    rawSearchItem(1, "Poulet entier frais", "Metro", 11),
    rawSearchItem(2, "Pilons de poulet", "Adonis", 12), // badgé 🌙 (Adonis + poulet), sans le mot « halal »
    rawSearchItem(3, "Poulet halal certifié", "Metro", 11), // badgé 🌙 (mot « halal »)
    rawSearchItem(4, "Ailes de poulet", "IGA", 13),
  ];
  const typedOnlyItems = [
    rawSearchItem(3, "Poulet halal certifié", "Metro", 11),
    // Flipp le renvoie pour « poulet halal » mais PAS pour « poulet » : l'ancien chemin fusionné
    // l'ajoutait (sur-ensemble 15 vs 14 en ligne le 16 déc.) ; le filtre client ne peut pas le voir.
    rawSearchItem(9, "Cuisses de poulet halal", "Metro", 11),
  ];
  const nameById = new Map(
    [...baseItems, ...typedOnlyItems].map((it) => [it.id, { name: it.name, merchant: it.merchant_name }])
  );

  it("mêmes cartes et même compte que le filtre 🌙 sur la recherche de base", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("cocoquebec")) return jsonResponse([]);
      if (url.includes("/items/search")) {
        const q = new URL(url).searchParams.get("q") ?? "";
        if (q === "poulet") return jsonResponse({ items: baseItems, facets: { filters: [] } });
        if (q === "poulet halal") return jsonResponse({ items: typedOnlyItems, facets: { filters: [] } });
        return jsonResponse({ items: [], facets: { filters: [] } });
      }
      const m = url.match(/\/items\/(\d+)\?/);
      if (m) {
        const known = nameById.get(Number(m[1]));
        return jsonResponse({
          item: { id: Number(m[1]), merchant: known?.merchant ?? "Metro", name: known?.name ?? "Poulet", price: 5.99 },
        });
      }
      throw new Error(`fetch non simulé: ${url}`);
    }) as typeof fetch;
    try {
      const base = await runSearch("poulet", "", false, "H1G2T4");
      const typed = await runSearch("poulet halal", "", false, "H1G2T4");
      const expected = keepHalalBadged([base.items]).map((it) => `${it.flyerId}:${it.id}`).sort();
      const actual = typed.items.map((it) => `${it.flyerId}:${it.id}`).sort();
      assert.deepEqual(actual, expected);
      assert.deepEqual(actual, ["11:3", "12:2"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
