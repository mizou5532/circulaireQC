import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dedupeFavoriteMerchants, dedupeFlyerItems, dedupeFlyerSummaries } from "../dedupe";
import { formatQuebecFlyerTitle } from "../flyer-title";
import { classifyAisle, formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import { buildRefinementSteps } from "../search-taxonomy";
import type { FlyerItem, FlyerSummary } from "../types";

let nextId = 1;
function item(o: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = o.price !== undefined ? o.price : 4.99;
  return {
    id: o.id ?? nextId++,
    flyerId: 1,
    merchant: o.merchant ?? "Maxi",
    name: o.name,
    brand: null,
    description: o.description ?? null,
    saleStory: null,
    price,
    originalPrice: null,
    priceDisplay: formatPriceDisplay(price, null, o.postPriceText ?? null),
    prePriceText: null,
    postPriceText: o.postPriceText ?? null,
    discountPercent: null,
    validFrom: null,
    validTo: null,
    unitInfo: parseNormalizedUnit(price, o.name, o.description, o.postPriceText),
    aisle: classifyAisle(o.name, o.description),
    dietaryTags: [],
    normalizedKey: o.name.toLowerCase(),
  } as unknown as FlyerItem;
}

describe("V3.5 Lot 3 — [P1-8] Rayons classifyAisle", () => {
  const cases: Array<[string, string]> = [
    ["Pizza Ristorante", "Surgelés"],
    ["Ketchup Heinz 1 L", "Garde-manger"],
    ["Chaussettes orange", "Pharmacie & maison"],
    ["Sauce St-Hubert BBQ", "Garde-manger"],
    ["Barres granola Quaker", "Garde-manger"],
    ["Play-Doh 4 pots", "Pharmacie & maison"],
    ["Jus Oasis 1,75 L", "Boissons"],
    ["Café glacé Starbucks", "Boissons"],
    ["Moulin à café Hamilton Beach", "Pharmacie & maison"],
    ["Lego Duplo", "Pharmacie & maison"],
    ["Beurre à l'ail Compliments", "Produits laitiers & œufs"],
    ["Œufs gros calibre 12 un.", "Produits laitiers & œufs"],
    ["Gobelets en papier", "Pharmacie & maison"],
    ["Poitrines de poulet | THE BEST", "Viandes & poissons"],
    ["Pommes Cortland", "Fruits & légumes"],
    ["Pain tranché Villaggio", "Boulangerie"],
  ];
  for (const [name, aisle] of cases) {
    it(`${name} → ${aisle}`, () => assert.equal(classifyAisle(name), aisle));
  }
});

describe("V3.5 Lot 3 — [P1-9] Multipacks & non-alimentaire", () => {
  it("bière 24 x 355 ml → prix au 100 ml de la caisse (pas 24× trop cher)", () => {
    const u = parseNormalizedUnit(49.99, "Bière Budweiser", "24 x 355 ml");
    assert.equal(u?.quantity, 8520);
    assert.ok((u?.per100ml ?? 99) < 1);
  });

  it("formulations québécoises de caisses", () => {
    assert.equal(parseNormalizedUnit(39.99, "Corona", "24 canettes de 355 ml")?.quantity, 8520);
    assert.equal(parseNormalizedUnit(24.99, "Bière", "12 bout. 341 ml")?.quantity, 4092);
    assert.equal(parseNormalizedUnit(49.99, "Bière", "24/355 ml")?.quantity, 8520);
    assert.equal(parseNormalizedUnit(49.99, "Bière Molson", "caisse de 24 (355 ml)")?.quantity, 8520);
  });

  it("garde de vraisemblance : bière à plus de 15 $/100 ml refusée", () => {
    assert.equal(parseNormalizedUnit(73.49, "Bière Budweiser caisse", "355 ml"), null);
  });

  it("zéro $/100 ml sur friteuse / poêle, zéro $/100 g sur papier hygiénique ; $/u. conservé", () => {
    assert.equal(parseNormalizedUnit(84, "Friteuse à air Ninja 3,5 L"), null);
    assert.equal(parseNormalizedUnit(29.99, "Poêle à frire antiadhésive 28 cm", "1,2 L"), null);
    const tp = parseNormalizedUnit(6.99, "Papier hygiénique Cashmere 12 rouleaux", "1200 g");
    assert.equal(tp?.per100g, null);
    assert.equal(tp?.perUnit, 0.58);
    const cups = parseNormalizedUnit(3.99, "Gobelets en papier 50 gobelets", "500 g");
    assert.equal(cups?.per100g, null);
  });

  it("plage de poids → estimation « ~ » (Ritz 162–212 g)", () => {
    const u = parseNormalizedUnit(3.49, "Craquelins Ritz", "162-212 g");
    assert.equal(u?.isEstimated, true);
    // V3.6 : plus de point milieu (187 g) — fourchette réelle, tri sur le plus petit format
    assert.equal(u?.quantity, 162);
  });

  it("aliments ordinaires non affectés", () => {
    assert.equal(parseNormalizedUnit(4.97, "Beurre Lactantia 454 g")?.per100g, 1.09);
    assert.equal(parseNormalizedUnit(3.99, "Jus Tropicana 1,36 L")?.quantity, 1360);
  });
});

describe("V3.5 Lot 3 — [P1-7] Déduplication", () => {
  it("Shoppers Drug Mart + Pharmaprix → 1 ligne ; Pain La Récolte 3× → 1 ligne", () => {
    const list = dedupeFlyerItems([
      item({ name: "REVLON Super Lustrous", price: 8.99, merchant: "Shoppers Drug Mart" }),
      item({ name: "REVLON Super Lustrous", price: 8.99, merchant: "Pharmaprix" }),
      item({ name: "Pain La Récolte", price: 2.5 }),
      item({ name: "Pain La Récolte", price: 2.5 }),
      item({ name: "PAIN LA RÉCOLTE", price: 2.5 }),
    ]);
    assert.equal(list.length, 2);
  });

  it("deux prix différents pour un même nom restent visibles", () => {
    const list = dedupeFlyerItems([
      item({ name: "Bavette Houston", price: 7.99 }),
      item({ name: "Bavette Houston", price: 5.47 }),
    ]);
    assert.equal(list.length, 2);
  });

  it("double Costco en favoris → 1 seule bannière", () => {
    const favs = dedupeFavoriteMerchants([
      { merchantId: 2565, merchantName: "Costco", merchantLogo: null },
      { merchantId: 990000001, merchantName: "Costco", merchantLogo: null },
      { merchantId: 1, merchantName: "Shoppers Drug Mart", merchantLogo: null },
      { merchantId: 2, merchantName: "Pharmaprix", merchantLogo: null },
    ]);
    assert.equal(favs.length, 2);
  });

  it("circulaires identiques (bannière + titre + dates) dédupliquées", () => {
    const f = (id: number, merchant: string) =>
      ({ id, merchant, name: "Circulaire", validFrom: "2026-11-27", validTo: "2026-12-03" }) as FlyerSummary;
    assert.equal(dedupeFlyerSummaries([f(1, "Super C"), f(2, "Super C"), f(3, "Maxi")]).length, 2);
  });
});

describe("V3.5 Lot 3 — [P1-8] « Avec os ou désossée ? » seulement sur des viandes", () => {
  it("recherche « beurre » avec un parasite « filet » → aucune question viande", () => {
    const steps = buildRefinementSteps(
      [
        item({ name: "Beurre Lactantia 454 g", price: 4.97 }),
        item({ name: "Beurre Gay Lea 454 g", price: 5.49 }),
        item({ name: "Beurre Compliments 454 g", price: 4.77 }),
        item({ name: "Filet de porc au beurre de pomme", price: 6.99 }),
        item({ name: "Poulet entier avec os", price: 2.85, postPriceText: "/lb" }),
      ],
      {}
    );
    assert.equal(steps.some((s) => s.key === "boneStyle" || s.key === "prepForm" || s.key === "skinStyle"), false);
  });
});

describe("V3.5 — [P1-14] Titres de circulaires traduits", () => {
  it("traduit et nettoie les titres Flipp anglais", () => {
    assert.equal(formatQuebecFlyerTitle("Weekly Flyer - Valid Thursday November 27 - Wednesday December 3"), "Circulaire de la semaine");
    assert.equal(formatQuebecFlyerTitle("Flyer"), "Circulaire");
    assert.equal(formatQuebecFlyerTitle("Indexed"), "Catalogue complet");
    assert.equal(formatQuebecFlyerTitle("Sante"), "Santé");
    assert.equal(formatQuebecFlyerTitle("Holiday Insiders Report"), "Guide des Fêtes");
    assert.equal(formatQuebecFlyerTitle("quand c'est simple c'est encore mmmeilleur"), "quand c'est simple c'est encore mmmeilleur");
    assert.equal(formatQuebecFlyerTitle(""), "Circulaire");
  });
});
