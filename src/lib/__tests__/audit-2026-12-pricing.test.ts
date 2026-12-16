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
    assert.equal(p.priceDisplay, `4,44${NB}$ (membre) / 4,99${NB}$ sans carte`);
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
    assert.equal(p.priceDisplay, `1,97${NB}$/lb (Scène+) / 2,49${NB}$/lb sans carte`);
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
    assert.equal(p.priceDisplay, `1,97${NB}$ (Scène+) / 2,49${NB}$ sans carte`);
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

describe("Audit §4.3 — même règle pour les prix « le 100 g » (régulier au kilo ou à la livre)", () => {
  it("Adonis raisins Sultana : 0,99 $ le 100 g, régulier 10,90 $/kg = 1,09 $ → -9 % (jamais -91 %)", () => {
    const p = resolveOfferPricing({
      name: "Sultana raisins",
      merchant: "Adonis",
      rawPrice: "0.99",
      postPriceText: "le 100 g",
      description: "le 100 g",
      rawOriginalPrice: "10.9",
      dollarsOff: 9.91,
      percentOff: 91,
    });
    assert.equal(p.priceUnit, "100g");
    assert.equal(p.originalPrice, 1.09);
    assert.equal(p.discountPercent, 9);
  });

  it("IGA simili-crabe : 2,29 $/100 g (10,39 $/lb), régulier 11,29 $/lb = 2,49 $ → -8 % (jamais -80 %)", () => {
    const p = resolveOfferPricing({
      name: "SALADE DE SIMILI CRABE C'EST PRÊT",
      merchant: "IGA",
      rawPrice: "2.29",
      description: "Épicée, À l'aneth\n10,39 $/lb",
      rawOriginalPrice: "11.29",
      dollarsOff: 9,
      percentOff: 80,
    });
    assert.equal(p.priceUnit, "100g");
    assert.equal(p.originalPrice, 2.49);
    assert.equal(p.discountPercent, 8);
  });

  it("Metro crabe des neiges : 4,49 $ le 100 g, régulier 21,99 $/lb = 4,85 $ → -7 %", () => {
    const p = resolveOfferPricing({
      name: "SECTION DE CRABE DES NEIGES | SNOW CRAB SECTION",
      merchant: "Metro",
      rawPrice: "4.49",
      postPriceText: "le 100 g 20,36$/lb",
      description: "surgelées, cuites",
      rawOriginalPrice: "21.99",
      dollarsOff: 17.5,
      percentOff: 80,
    });
    assert.equal(p.originalPrice, 4.85);
    assert.equal(p.discountPercent, 7);
  });

  it("IGA saucissons : 3,99 $/100 g, régulier 21,27 $/lb = 4,69 $ → -15 %", () => {
    const p = resolveOfferPricing({
      name: "SAUCISSONS",
      merchant: "IGA",
      rawPrice: "3.99",
      postPriceText: "/100g",
      description: "Selection variée\n18,10$/lb",
      rawOriginalPrice: "21.27",
      dollarsOff: 17.28,
      percentOff: 81,
    });
    assert.equal(p.originalPrice, 4.69);
    assert.equal(p.discountPercent, 15);
  });

  it("Adonis café oriental « reg. 39,90 kg » (sans barre) : régulier 3,99 $ le 100 g → -3 %", () => {
    const p = resolveOfferPricing({
      name: "CAFÉ ORIENTAL | ORIENTAL COFFEE",
      merchant: "Adonis",
      rawPrice: "3.89",
      postPriceText: "le 100 g",
      description: "choix varié\nreg. 39,90 kg",
    });
    assert.equal(p.originalPrice, 3.99);
    assert.equal(p.discountPercent, 3);
  });

  it("Adonis arachides « reg. 12,90 kg » = 1,29 $ le 100 g, moins cher que 1,39 $ : aucun rabais inventé", () => {
    const p = resolveOfferPricing({
      name: "ARACHIDE ROUGE SUCRÉE | RED SWEET PEANUTS",
      merchant: "Adonis",
      rawPrice: "1.39",
      postPriceText: "le 100 g",
      description: "reg. 12,90 kg",
    });
    assert.equal(p.originalPrice, null);
    assert.equal(p.discountPercent, null);
  });

  it("Marché Richelieu « reg. 13.79/lb - 16.95/kg » : deux unités, pas une fourchette → -50 % comme annoncé", () => {
    const p = resolveOfferPricing({
      name: "FILETS DE PORC FRAIS | FRESH PORK TENDERLOINS",
      merchant: "Marché Richelieu",
      rawPrice: "3.88",
      postPriceText: "/lb 8,55/kg",
      description: "format économique\n\nreg. 13.79/lb - 16.95/kg",
      saleStory: "50% de rabais",
      percentOff: 50,
    });
    assert.equal(p.priceUnit, "lb");
    assert.equal(p.originalPrice, 7.69);
    assert.equal(p.discountPercent, 50);
  });

  it("Bonichoix pepperoni 8,57 $/lb avec un « 100,00$/kg » aberrant : aucun rabais de -81 %", () => {
    const p = resolveOfferPricing({
      name: "PEPPERONI ROMA",
      merchant: "Marché Bonichoix",
      rawPrice: "8.57",
      postPriceText: "100,00$/kg",
      description: "8,57 $/lb",
    });
    assert.equal(p.discountPercent, null);
  });

  it("un vrai régulier au 100 g reste tel quel (Les Marchés Tradition pepperoni : rég. 9,93 $/lb → -14 %)", () => {
    const p = resolveOfferPricing({
      name: "PEPPERONI ROMA",
      merchant: "Les Marchés Tradition",
      rawPrice: "1.89",
      postPriceText: "/100g 8,57$/lb",
      description: "Rég. 9,93$/lb",
      saleStory: "50 Scène+ PTS à l'achat de 200 g ou plus",
    });
    assert.equal(p.originalPrice, 2.19);
    assert.equal(p.discountPercent, 14);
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

describe("Audit §4.2, §4.5 — l'unité du prix vient du prix lui-même (données Flipp réelles)", () => {
  // Les deux fiches « PORC HACHÉ MAIGRE » du circulaire IGA 8253412 : la fiche anglaise porte un texte
  // abîmé (« 11,19$/kg a 1,95$/kg ») qui faisait afficher « 1,97 $/kg ».
  it("IGA (fiche anglaise abîmée) : jamais « /kg » tiré d'un montant qui n'est pas le prix", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const p = resolveItemPricing({
      name: "PORC HACHÉ MAIGRE",
      merchant: "IGA",
      rawPrice: "1.97",
      prePriceText: "Prix Membre Scène+",
      postPriceText: null,
      description: "Family size\n11,19$/kg a 1,95$/kg",
      rawOriginalPrice: "2.49",
      dollarsOff: 0.52,
      percentOff: 21,
    });
    assert.equal(p.priceUnit, null);
    assert.equal(p.priceDisplay, `1,97${NB}$ (Scène+) / 2,49${NB}$ sans carte`);
    assert.doesNotMatch(p.priceDisplay, /\/kg/);
  });

  it("comptoir « le 100 g — 19,01 $/lb » : 4,19 $/100 g (et non 4,19 $/lb)", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const { parseNormalizedUnit } = await import("../pricing");
    const input = {
      name: "FROMAGE OKA RACLETTE | OKA RACLETTE CHEESE",
      merchant: "Provigo",
      rawPrice: "4.19",
      postPriceText: "le 100 g 19,01$/lb",
      saleStory: "format écono",
      description: "min 400 g",
    };
    const p = resolveItemPricing(input);
    assert.equal(p.priceUnit, "100g");
    assert.equal(p.priceDisplay, `4,19${NB}$/100${NB}g`);
    const u = parseNormalizedUnit(4.19, input.name, input.description, input.postPriceText, input.saleStory);
    assert.equal(u?.per100g, 4.19);
    assert.equal(u?.perLb, 19.01);
  });

  it("saumon fumé « le 100 g — 29,44/lb, rég. 30,99/lb » : 6,49 $/100 g, rabais 5 % (et non -79 %)", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const p = resolveItemPricing({
      name: "TRIO SAUMON FUMÉ À FROID | COLD SMOKED SALMON TRIO",
      merchant: "Provigo",
      rawPrice: "6.49",
      postPriceText: "le 100 g",
      description: "29,44/lb\nreg. 30,99/lb - 68,32/kg",
      disclaimerText: "MAGASINS PARTICIPANTS SEULEMENT",
    });
    assert.equal(p.priceDisplay, `6,49${NB}$/100${NB}g`);
    assert.equal(p.discountPercent, 5);
  });

  it("fromage « Pièce de 400 g et plus — 14,92 $/lb », 30 % de rabais : 3,29 $/100 g et -30 %", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const p = resolveItemPricing({
      name: "FROMAGE GRAND CHEDDAR 3 ANS OU BRIE DOUBLE CRÈME L'EXTRA AGROPUR",
      merchant: "IGA",
      rawPrice: "3.29",
      saleStory: "30% DE RABAIS/off",
      description: "Pièce de 400 g et plus\n14,92 $/lb",
      dollarsOff: 15.85,
      percentOff: 83,
    });
    assert.equal(p.priceDisplay, `3,29${NB}$/100${NB}g`);
    assert.equal(p.discountPercent, 30);
  });

  it("crevettes Maxi « 36-55/LB, 300 g » à 5,88 $ : prix du sac, 1,96 $/100 g (8,89 $/lb), pas 5,88 $/lb", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const { inferStandardQuebecUnitInfo } = await import("../pricing");
    const name = "CREVETTES CRUES OU CUITES 36-55/LB, 300 G";
    const p = resolveItemPricing({ name, merchant: "Maxi", rawPrice: "5.88" });
    assert.equal(p.priceDisplay, `5,88${NB}$`);
    const u = inferStandardQuebecUnitInfo(5.88, name);
    assert.equal(u?.per100g, 1.96);
    assert.equal(u?.perLb, 8.89);
  });

  it("vins « 9,59 $ -16,80$ » : une fourchette « 9,59 $ à 16,80 $ », jamais un montant négatif", async () => {
    const { resolveItemPricing } = await import("../flipp");
    const p = resolveItemPricing({
      name: "VINS ROUGES OU BLANCS DE 750 ML",
      merchant: "Maxi",
      rawPrice: "9.59",
      postPriceText: "-16,80$",
      saleStory: "Économisez 20%",
      disclaimerText: "voir sélection en magasin",
      percentOff: 20,
    });
    assert.equal(p.priceDisplay, `9,59${NB}$ à 16,80${NB}$`);
    assert.equal(p.discountPercent, 20);
  });

  it("Metro truite « 2/5,00 $ ou 2,99 $ l'unité », régulier 5,99 $ pour le lot : -17 % (et non -58 %)", () => {
    const p = resolveOfferPricing({
      name: "TRUITE STEELHEAD TRUE NORTH | TRUE NORTH STEELHEAD TROUT",
      merchant: "Metro",
      rawPrice: "5.0",
      prePriceText: "2/",
      postPriceText: "ou 2,99$ l'unité",
      description: "surgelee, 50 g",
      rawOriginalPrice: "5.99",
      dollarsOff: 0.99,
      percentOff: 17,
    });
    assert.equal(p.price, 2.5);
    assert.equal(p.priceDisplay, `2,50${NB}$/unité (2 pour 5${NB}$)`);
    assert.equal(p.discountPercent, 17);
  });
});
