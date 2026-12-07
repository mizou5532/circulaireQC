import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveOfferPricing } from "../offer-pricing";

/**
 * Audit du 7 déc. 2026 — §4 « Prix et unités ». Données RÉELLES relevées sur Flipp
 * (`/flipp/items/{id}?locale=fr-ca&postal_code=H2X1Y4`), semaine du 3 au 9 déc. 2026.
 */
const NB = " ";

describe("Audit §4.2 — prix membre affichés avec leur condition", () => {
  it("Metro beurre Sélection : « 4,44 $ (membre) / 4,99 $ », régulier 6,49 $", () => {
    const p = resolveOfferPricing({
      name: "BEURRE SELECTION | SELECTION BUTTER",
      merchant: "Metro",
      rawPrice: "4.44",
      prePriceText: "prix membre",
      postPriceText: null,
      saleStory: null,
      description: "454 g, Mieux‑être biologique,\nNatrel sans lactose, 250 g,\nchoix varié",
      disclaimerText: "prix spécial 4.99",
      rawOriginalPrice: "6.49",
      dollarsOff: 2.05,
      percentOff: 32,
    });
    assert.equal(p.price, 4.44);
    assert.deepEqual(p.member, { programLabel: "membre", nonMemberPrice: 4.99 });
    assert.equal(p.originalPrice, 6.49);
    assert.equal(p.priceDisplay, `4,44${NB}$ (membre) / 4,99${NB}$`);
  });

  it("IGA porc haché maigre : « 1,97 $/lb (Scène+) / 2,49 $/lb »", () => {
    const p = resolveOfferPricing({
      name: "PORC HACHÉ MAIGRE",
      merchant: "IGA",
      rawPrice: "1.97",
      prePriceText: "Prix Membre Scène+",
      postPriceText: "/lb 4,34$/kg",
      description: "Parties fraîches et surgelées\nFormat familial\n\nRég. 11,19$/kg à 11,99$/kg",
      disclaimerText: "Sans carte Scène+ 2.49",
      rawOriginalPrice: null,
    });
    assert.equal(p.price, 1.97);
    assert.equal(p.priceUnit, "lb");
    assert.deepEqual(p.member, { programLabel: "Scène+", nonMemberPrice: 2.49 });
    assert.equal(p.priceDisplay, `1,97${NB}$/lb (Scène+) / 2,49${NB}$/lb`);
    // Régulier le plus bas (11,19 $/kg) converti à la livre : 5,08 $/lb → -61 %
    assert.equal(p.originalPrice, 5.08);
    assert.equal(p.discountPercent, 61);
  });

  it("IGA (recherche) : le prix sans carte rangé dans original_price est reconnu", () => {
    const p = resolveOfferPricing({
      name: "PORC HACHÉ MAIGRE",
      merchant: "IGA",
      rawPrice: 1.97,
      prePriceText: "Prix Membre Scène+",
      rawOriginalPrice: 2.49,
    });
    assert.deepEqual(p.member, { programLabel: "Scène+", nonMemberPrice: 2.49 });
    assert.equal(p.priceDisplay, `1,97${NB}$ (Scène+) / 2,49${NB}$`);
  });

  it("des points de fidélité ne sont PAS un prix membre", () => {
    const p = resolveOfferPricing({
      name: "CAFÉ MOULU",
      merchant: "Maxi",
      rawPrice: "6.99",
      saleStory: "Obtenez 2000 points PC Optimum",
    });
    assert.equal(p.member, null);
    assert.equal(p.priceDisplay, `6,99${NB}$`);
  });
});

describe("Audit §4.3 — rabais calculés dans la même unité ($/kg vs $/lb, Mayrand)", () => {
  it("jarret de porc : régulier 2,40 $/lb (pas 5,29 $), rabais 62 % comme le détaillant", () => {
    const p = resolveOfferPricing({
      name: "Jarret de porc avec couenne",
      merchant: "Mayrand",
      rawPrice: "0.89",
      postPriceText: "/lb 2,40$/lb",
      description: "Congelé\n\n1,96$/kg",
      saleStory: "62% de rabais",
      dollarsOff: 4.4,
      percentOff: 83,
    });
    assert.equal(p.priceUnit, "lb");
    assert.equal(p.originalPrice, 2.4);
    assert.equal(p.discountPercent, 62);
    assert.equal(p.priceDisplay, `0,89${NB}$/lb`);
  });

  it("bœuf haché mi-maigre : régulier 14,99 $/kg = 6,80 $/lb → -32 % (et non -69 %)", () => {
    const p = resolveOfferPricing({
      name: "Bœuf haché mi-maigre",
      merchant: "Mayrand",
      rawPrice: "4.59",
      postPriceText: "/lb",
      description: "Frais\n52239\n10,12$/kg\nPrix rég. : 14,99$/kg",
      saleStory: "32% de rabais",
      dollarsOff: 10.4,
      percentOff: 69,
    });
    assert.equal(p.priceUnit, "lb");
    assert.equal(p.originalPrice, 6.8);
    assert.equal(p.discountPercent, 32);
  });

  it("sans texte du détaillant, la conversion kg→lb est prouvée par le % annoncé", () => {
    const p = resolveOfferPricing({
      name: "Bœuf haché mi-maigre",
      merchant: "Mayrand",
      rawPrice: "4.59",
      postPriceText: "/lb",
      saleStory: "32% de rabais",
      dollarsOff: 10.4,
      percentOff: 69,
    });
    assert.equal(p.discountPercent, 32);
    assert.equal(p.originalPrice, 6.8);
  });
});

describe("Audit §4.4 — offres groupées « N pour X $ » ramenées à l'unité", () => {
  it("Pasquier framboises : « 1,67 $/unité (3 pour 5 $) »", () => {
    const p = resolveOfferPricing({
      name: "Framboises",
      merchant: "Pasquier",
      rawPrice: "5.0",
      prePriceText: "3 POUR",
      description: "Pr.: É.-U. Mexique\n1/2 chopine",
    });
    assert.equal(p.price, 1.67);
    assert.deepEqual(p.multiBuy, { quantity: 3, total: 5, singlePrice: null });
    assert.equal(p.priceDisplay, `1,67${NB}$/unité (3 pour 5${NB}$)`);
  });

  it("MarchesTAU épinards : « 1,50 $/unité (2 pour 3 $) »", () => {
    const p = resolveOfferPricing({
      name: "EPINARDS BIOLOGIQUE",
      merchant: "MarchesTAU",
      rawPrice: "3.0",
      prePriceText: "2/",
      postPriceText: "CHAQUE",
    });
    assert.equal(p.price, 1.5);
    assert.equal(p.priceDisplay, `1,50${NB}$/unité (2 pour 3${NB}$)`);
  });

  it("« 1/2 chopine » ou « 1/2 prix » ne sont jamais des offres groupées", () => {
    const p = resolveOfferPricing({ name: "Bleuets", rawPrice: "2.99", saleStory: "1/2 prix", description: "1/2 chopine" });
    assert.equal(p.multiBuy, null);
    assert.equal(p.price, 2.99);
  });

  it("« 2 pour 7 $ ou 3,99 $ ch. » garde le prix à l'unité hors offre", () => {
    const p = resolveOfferPricing({
      name: "Céréales",
      rawPrice: "7.00",
      prePriceText: "2/",
      saleStory: "ou 3,99 $ ch.",
    });
    assert.deepEqual(p.multiBuy, { quantity: 2, total: 7, singlePrice: 3.99 });
    assert.equal(p.price, 3.5);
  });
});

describe("Audit §4.1 — aucun prix ≤ 0 $", () => {
  it("un montant négatif ou nul n'est jamais un prix", () => {
    for (const raw of ["-4.00", "0", "0.00", -5, 0]) {
      const p = resolveOfferPricing({ name: "Ramen shoyu au porc", rawPrice: raw as string | number });
      assert.equal(p.price, null);
      assert.equal(p.priceDisplay, "Voir circulaire");
    }
  });

  it("un rabais seul (« -4,00 $ ») n'est jamais affiché dans la case du prix", () => {
    const p = resolveOfferPricing({ name: "Ramen", rawPrice: null, saleStory: "-4,00 $ / paq." });
    assert.equal(p.priceDisplay, "Voir circulaire");
  });
});

describe("Audit §2 — à ne pas casser : prix fidèles", () => {
  it("Walmart beurre Great Value 4,97 $ (rég. 5,96 $)", () => {
    const p = resolveOfferPricing({
      name: "Beurre Great Value",
      merchant: "Walmart",
      rawPrice: 4.97,
      rawOriginalPrice: 5.96,
      saleStory: "Chute de prix",
    });
    assert.equal(p.price, 4.97);
    assert.equal(p.originalPrice, 5.96);
    assert.equal(p.discountPercent, 17);
    assert.equal(p.priceDisplay, `4,97${NB}$`);
    assert.equal(p.member, null);
    assert.equal(p.multiBuy, null);
  });

  it("Maxi framboises 170 g 1,98 $ et Super C bœuf haché 4,77 $/lb", () => {
    assert.equal(resolveOfferPricing({ name: "FRAMBOISES 170 G", rawPrice: "1.98" }).priceDisplay, `1,98${NB}$`);
    const beef = resolveOfferPricing({ name: "bœuf haché mi-maigre", rawPrice: 4.77, postPriceText: "/lb" });
    assert.equal(beef.price, 4.77);
    assert.equal(beef.priceDisplay, `4,77${NB}$/lb`);
  });
});
