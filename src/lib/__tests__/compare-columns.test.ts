import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { barShares, describeGap, groupOffersByMerchant, offerKeyOf, pickColumnOffers } from "../compare-columns";
import { parseNormalizedUnit } from "../pricing";
import type { FlyerItem } from "../types";

function offer(id: number, merchant: string, name: string, price: number | null, over: Partial<FlyerItem> = {}): FlyerItem {
  return {
    id,
    flyerId: 100 + id,
    merchant,
    merchantId: null,
    merchantLogo: null,
    name,
    brand: null,
    description: null,
    saleStory: null,
    price,
    originalPrice: null,
    priceDisplay: price === null ? "Prix à vérifier" : `${price.toFixed(2).replace(".", ",")} $`,
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: "2026-12-24",
    validTo: "2026-12-30",
    aisle: "Produits laitiers & œufs",
    unitInfo: price === null ? null : parseNormalizedUnit(price, name, null, null, null),
    discountPercent: null,
    dietaryTags: [],
    ...over,
  } as FlyerItem;
}

const metro = offer(1, "Metro", "Beurre 454 g", 5);
const metro2 = offer(2, "metro", "Beurre 250 g", 4);
const maxi = offer(3, "Maxi", "Beurre 454 g", 5.5);
const iga = offer(4, "IGA", "Beurre 454 g", 7.5);

describe("Comparer Vitrine : une colonne par magasin", () => {
  it("regroupe les offres par magasin, dans l'ordre reçu, même si le nom change de casse", () => {
    const groups = groupOffersByMerchant([metro, maxi, metro2, iga]);
    assert.deepEqual(groups.map((g) => [g.merchant, g.offers.map((o) => o.id)]), [
      ["Metro", [1, 2]],
      ["Maxi", [3]],
      ["IGA", [4]],
    ]);
  });

  it("montre par défaut la meilleure offre de chaque magasin, sans répéter un magasin", () => {
    const cols = pickColumnOffers(groupOffersByMerchant([metro, metro2, maxi, iga]), 3, []);
    assert.deepEqual(cols.map((o) => o.id), [1, 3, 4]);
  });

  it("jamais plus de colonnes que de magasins", () => {
    assert.equal(pickColumnOffers(groupOffersByMerchant([metro, metro2]), 4, []).length, 1);
    assert.deepEqual(pickColumnOffers([], 4, []), []);
  });

  it("garde le choix fait dans une colonne et remplit les autres sans doublon", () => {
    const groups = groupOffersByMerchant([metro, metro2, maxi, iga]);
    // Maxi choisi dans la 1re colonne : la 2e prend Metro, pas Maxi une deuxième fois.
    assert.deepEqual(pickColumnOffers(groups, 2, [offerKeyOf(maxi)]).map((o) => o.id), [3, 1]);
    // Deux offres du même magasin côte à côte : permis quand c'est voulu.
    assert.deepEqual(pickColumnOffers(groups, 2, [offerKeyOf(metro), offerKeyOf(metro2)]).map((o) => o.id), [1, 2]);
  });

  it("un choix disparu (filtre changé) revient à l'offre par défaut", () => {
    const groups = groupOffersByMerchant([metro, maxi]);
    assert.deepEqual(pickColumnOffers(groups, 2, ["999-999", null]).map((o) => o.id), [1, 3]);
  });
});

describe("Comparer Vitrine : écart avec le meilleur prix", () => {
  it("la meilleure offre n'a pas d'écart", () => {
    assert.equal(describeGap(metro, metro, "100g"), "Aucun");
  });

  it("compare au 100 g quand c'est possible", () => {
    assert.equal(describeGap(maxi, metro, "100g"), "+10\u00a0%");
    assert.equal(describeGap(metro2, metro, "100g"), "+45\u00a0%");
  });

  it("un écart minuscule est dit comme tel, jamais « +1 % »", () => {
    assert.equal(describeGap(offer(9, "Super C", "Beurre 454 g", 5.05), metro, "100g"), "Presque rien");
  });

  it("n'invente jamais un écart entre deux formats qui ne se comparent pas", () => {
    assert.equal(describeGap(offer(10, "Walmart", "Beurre", null), metro, "100g"), "Pas comparable");
    assert.equal(describeGap(offer(11, "Walmart", "Beurre", 4), metro, "100g"), "Pas comparable");
    assert.equal(describeGap(metro, null, "100g"), "—");
  });
});

describe("Comparer Vitrine : barres du classement", () => {
  it("la barre suit le prix au 100 g, la plus longue est la plus chère", () => {
    const shares = barShares([metro, maxi, iga]);
    assert.equal(shares.get(offerKeyOf(iga)), 1);
    assert.ok(Math.abs((shares.get(offerKeyOf(metro)) ?? 0) - 5 / 7.5) < 0.01);
    assert.ok((shares.get(offerKeyOf(maxi)) ?? 0) > (shares.get(offerKeyOf(metro)) ?? 0));
  });

  it("chaque unité a sa propre échelle et une offre sans prix comparable n'a pas de barre", () => {
    const lait = offer(20, "Metro", "Lait 2 L", 4);
    const sans = offer(21, "Metro", "Beurre", 4);
    const shares = barShares([metro, iga, lait, sans]);
    assert.equal(shares.get(offerKeyOf(lait)), 1);
    assert.equal(shares.get(offerKeyOf(iga)), 1);
    assert.equal(shares.has(offerKeyOf(sans)), false);
  });
});
