import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sortFavoriteOffers, type WatchOfferCandidate } from "../favorite-filters";
import { parseAlertInput } from "../alert-matching";
import { evaluateWatchProduct, stepTarget, watchStatus } from "../favorite-watch";
import { resolveOfferTiming } from "../offer-timing";
import { offerScore10 } from "../offer-score";
import { parseNormalizedUnit } from "../pricing";
import { analyzeProductAnatomy } from "../product-anatomy";
import type { FavoriteProduct, FlyerItem } from "../types";

const NOW = new Date("2026-12-28T15:00:00-05:00");

function item(id: number, name: string, price: number | null, extra: Partial<FlyerItem> = {}): FlyerItem {
  const description = extra.description ?? null;
  return {
    id,
    flyerId: 900 + id,
    name,
    brand: null,
    description,
    price,
    originalPrice: null,
    priceDisplay: price === null ? "Rabais" : `${price.toFixed(2).replace(".", ",")} $`,
    postPriceText: null,
    saleStory: null,
    discountPercent: null,
    merchant: "Maxi",
    merchantId: 1,
    merchantLogo: null,
    cutoutImageUrl: null,
    validFrom: "2026-12-24",
    validTo: "2026-12-30",
    aisle: "Garde-manger",
    unitInfo: parseNormalizedUnit(price, name, description),
    ...extra,
  } as FlyerItem;
}

const candidate = (it: FlyerItem): WatchOfferCandidate => ({
  item: it,
  anatomy: analyzeProductAnatomy(it),
  timing: resolveOfferTiming(it, NOW),
  score10: offerScore10(it),
});

describe("tri au prix unitaire des offres d'un favori", () => {
  it("ne mélange pas le $/100 ml d'un café froid avec le $/100 g du café moulu", () => {
    const offers = [
      candidate(item(1, "Café glacé, 1,18 L", 5.99)),
      candidate(item(2, "Café moulu, 925 g", 15.99)),
      candidate(item(3, "Café en grains, 907 g", 19.99)),
    ];
    assert.deepEqual(
      sortFavoriteOffers(offers, "unit").map((o) => o.item.id),
      [2, 3, 1],
      "les deux cafés au poids passent avant celui au volume, même si 0,51 $/100 ml « semble » plus bas"
    );
  });

  it("garde le volume en premier quand la plupart des offres sont au volume", () => {
    const offers = [
      candidate(item(1, "Lait en poudre, 500 g", 4.99)),
      candidate(item(2, "Lait, 2 L", 4.29)),
      candidate(item(3, "Lait, 4 L", 7.39)),
    ];
    assert.deepEqual(sortFavoriteOffers(offers, "unit").map((o) => o.item.id), [3, 2, 1]);
  });
});

const favorite = (patch: Partial<FavoriteProduct> = {}): FavoriteProduct => ({
  id: "f1",
  query: "beurre",
  label: "Beurre",
  targetPrice: 5,
  preferredUnit: "item",
  createdAt: "2026-12-01T00:00:00Z",
  ...patch,
});

describe("évaluation d'un produit suivi", () => {
  it("la meilleure offre sous la cible donne le signal d'achat", () => {
    const row = evaluateWatchProduct(favorite(), [item(1, "Beurre salé, 454 g", 4.88), item(2, "Beurre salé, 454 g", 6.49)], "active", "unit", NOW);
    assert.equal(row.best?.item.id, 1);
    assert.equal(row.signal, "buy");
    assert.equal(row.hitTarget, true);
  });

  it("une offre de la semaine prochaine est annoncée quand il n'y a rien cette semaine", () => {
    const next = item(3, "Beurre salé, 454 g", 4.5, { validFrom: "2026-12-31", validTo: "2027-01-06" });
    const row = evaluateWatchProduct(favorite(), [next], "active", "unit", NOW);
    assert.equal(row.best, null);
    assert.equal(row.upcomingPreviewOffers.length, 1);
  });
});

describe("un mot pour dire où en est le produit suivi", () => {
  const butter = (price: number | null, extra: Partial<FlyerItem> = {}) => item(1, "Beurre salé, 454 g", price, extra);
  const status = (offers: FlyerItem[], fav: Partial<FavoriteProduct> = {}, pending = false, failed = false) =>
    watchStatus(evaluateWatchProduct(favorite(fav), offers, "active", "unit", NOW, pending), "active", failed).text;

  it("cible atteinte seulement quand le prix y est vraiment", () => {
    assert.equal(status([butter(4.88)]), "Cible atteinte");
    assert.notEqual(status([butter(5.01)]), "Cible atteinte");
    assert.notEqual(status([butter(4.88)], { targetPrice: null }), "Cible atteinte");
  });

  it("aucune offre : pourquoi, au lieu d'un faux « pas en circulaire »", () => {
    assert.equal(status([]), "Pas en circulaire");
    assert.equal(status([], {}, true), "Recherche en cours");
    assert.equal(status([], {}, false, true), "Pas de réponse");
    assert.equal(status([butter(4.5, { validFrom: "2026-12-31", validTo: "2027-01-06" })]), "Dès la semaine prochaine");
    assert.equal(status([butter(4.88)], { filters: { scope: "precise", brands: ["Lactantia"] } }), "Masqué par tes critères");
  });
});

describe("prix cible aux boutons − et +", () => {
  it("va au montant rond suivant, à un pas adapté au prix", () => {
    assert.equal(stepTarget(5, -1), 4.75);
    assert.equal(stepTarget(5, 1), 5.25);
    assert.equal(stepTarget(4.88, -1), 4.75);
    assert.equal(stepTarget(4.88, 1), 5);
    assert.equal(stepTarget(2.49, 1), 2.5);
    assert.equal(stepTarget(15.99, -1), 15.5);
    assert.equal(stepTarget(42, 1), 43);
  });

  it("ne descend jamais à zéro", () => {
    let v = 0.35;
    for (let i = 0; i < 10; i += 1) v = stepTarget(v, -1);
    assert.equal(v, 0.1);
  });
});

describe("« Suivre un produit » : le prix écrit avec le nom", () => {
  const parsed = (text: string) => {
    const p = parseAlertInput(text);
    return [p.label, p.query, p.targetPrice];
  };
  it("comprend les façons courantes de l'écrire", () => {
    assert.deepEqual(parsed("beurre 5 $"), ["beurre", "beurre", 5]);
    assert.deepEqual(parsed("beurre à 4,99 $"), ["beurre", "beurre", 4.99]);
    assert.deepEqual(parsed("Beurre 3,99"), ["Beurre", "beurre", 3.99]);
    assert.deepEqual(parsed("café max 15 $"), ["café", "cafe", 15]);
  });
  it("ne prend pas un format ni un gras pour un prix", () => {
    assert.deepEqual(parsed("Lait 3,25"), ["Lait 3,25", "lait 3 25", null]);
    assert.deepEqual(parsed("Pepsi 2 L"), ["Pepsi 2 L", "pepsi 2 l", null]);
    assert.equal(parseAlertInput("Œufs 12").targetPrice, null);
  });
});
