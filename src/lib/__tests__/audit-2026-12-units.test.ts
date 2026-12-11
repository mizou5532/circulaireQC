import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatPackSizeLabel, inferStandardQuebecUnitInfo, parseNormalizedUnit } from "../pricing";
import { analyzeProductAnatomy } from "../product-anatomy";
import { mergeItemWithDetail, resolveItemPricing, type EnrichedItemDetail } from "../flipp";
import type { FlyerItem } from "../types";
import { priceVariantsLabel } from "../dedupe";

/**
 * Audit déc. 2026 (§4.5) : erreurs d'unités et de prix unitaires. Chaque cas vient des vraies
 * données Flipp de la semaine du 3 au 9 déc. 2026 (textes recopiés tels quels).
 * Règle : afficher la vraie valeur, sinon « Prix à vérifier » ; jamais un poids aberrant déduit.
 */

const NBSP = " ";
const money = (s: string) => s.replace(/ \$/g, `${NBSP}$`);

describe("Audit §4.5 — « 102/120 g » = deux formats, pas 102 × 120 g", () => {
  it("Babybel (Provigo) : 3,75–4,41 $/100g, jamais 12,24 kg", () => {
    const u = parseNormalizedUnit(
      4.5,
      "COLLATIONS AU FROMAGE BABYBEL, 102/120 G OU FROMAGE TARTINABLE LA VACHE QUI RIT, 133/140 G | BABYBEL CHEESE SNACKS OR THE LAUGHING COW SPREADABLE CHEESE",
      "CERTAINES VARIÉTÉS",
      null,
      "Obtenez PC Optimum 4 000 pts d'achat de 2 4$ remise en points"
    );
    assert.ok(u);
    assert.ok(u.quantity <= 140, `format ${u.quantity} g`);
    assert.equal(u.displayBadge, money("3,75–4,41 $/100g"));
    assert.equal(u.isEstimated, true);
    assert.equal(u.formatSummary, "102–120 g", "la carte montre les deux formats");
  });

  it("galettes de riz Quaker (Maxi) « 90/199 g » : 1,26–2,78 $/100g, jamais 17,91 kg", () => {
    const u = parseNormalizedUnit(
      2.5,
      "GALETTES OU CROUSTILLES DE RIZ CRISPY MINIS QUAKER | RICE CAKES OR CHIPS, 90/199 g",
      "certaines variétés selected varieties",
      "+tx"
    );
    assert.ok(u);
    assert.equal(u.quantity, 90);
    assert.equal(u.displayBadge, money("1,26–2,78 $/100g"));
  });

  it("café Starbucks (Provigo) : jamais 18,18 kg (« 90/202 G » = deux formats)", () => {
    const u = parseNormalizedUnit(
      10,
      "\"CAFÉ MOULU, 283-340G, CAPSULES K-CUPS 10 UN. OU CAFE INSTANTANE 90/202 G STARBUCKS | STARBUCKS GROUND COFFEE, K-CUPPODS OR INSTANT COFFEE\"",
      "CERTAINES VARIÉTÉS"
    );
    assert.ok(u);
    assert.ok(u.quantity <= 340, `format ${u.quantity} g`);
  });

  it("« 24/355 ml » reste une caisse de 24 canettes", () => {
    const u = parseNormalizedUnit(12.99, "Boisson gazeuse Pepsi", "24/355 ml");
    assert.ok(u);
    assert.equal(u.packCount, 24);
    assert.equal(u.quantity, 8520);
  });
});

describe("Audit §4.5 — l'unité du prix vient du prix, pas du format", () => {
  it("jambon Fletcher « 1,10 $ 100G » (11,00 $/kg) : 1,10 $/100 g, jamais 0,01 $/100 g ni 11 kg", () => {
    const input = {
      name: "Jambon cuit Fletcher / Cooked Ham",
      merchant: "Vie En Vert",
      rawPrice: "1.10",
      postPriceText: "100G",
      description: "11.00kg",
    };
    const u = parseNormalizedUnit(1.1, input.name, input.description, input.postPriceText);
    assert.ok(u);
    assert.equal(u.per100g, 1.1);
    assert.equal(u.displayBadge, money("1,10 $/100g"));
    const pricing = resolveItemPricing(input);
    assert.equal(pricing.priceUnit, "100g");
    assert.equal(pricing.priceDisplay, `1,10${NBSP}$/100${NBSP}g`);
  });

  it("dosettes Tassimo (Tigre Géant) : 6,77 $ CH., le « 2.57-6.21/100 g » est le prix unitaire, pas le prix", () => {
    const input = {
      name: "Dosettes de café Tassimo",
      merchant: "Tigre Géant",
      rawPrice: "6.77",
      postPriceText: "CH.",
      saleStory: "ÉCONOMISEZ JUSQU'À 5,70",
      description: "Assort. 109-263 g #595481 2.57-6.21/100 g",
    };
    const u = parseNormalizedUnit(6.77, input.name, input.description, input.postPriceText, input.saleStory);
    assert.ok(u);
    assert.equal(u.displayBadge, money("2,57–6,21 $/100g"));
    const pricing = resolveItemPricing(input);
    assert.equal(pricing.priceUnit, null);
    assert.equal(pricing.priceDisplay, money("6,77 $/ch."));
  });

  it("croustilles Quaker (Pasquier) « 100g / 199g » à 2,99 $ /ch : pas « 2,99 $/100 g »", () => {
    const input = {
      name: "Croustilles de riz ou Galettes de riz Crispy Minis <<Quaker>>",
      merchant: "Pasquier",
      rawPrice: "2.99",
      postPriceText: "/ch",
      description: "100g / 199g",
    };
    const pricing = resolveItemPricing(input);
    assert.equal(pricing.priceUnit, null);
    assert.equal(pricing.priceDisplay, money("2,99 $/ch."));
    const u = parseNormalizedUnit(2.99, input.name, input.description, input.postPriceText);
    assert.ok(u);
    assert.equal(u.displayBadge, money("1,50–2,99 $/100g"));
  });

  it("un vrai prix au 100 g reste au 100 g (« 1,49 $/100g — 6,76 $/lb », Pasquier)", () => {
    const pricing = resolveItemPricing({
      name: "Jambon Forêt-Noire",
      merchant: "Pasquier",
      rawPrice: "1.49",
      postPriceText: "/100g",
      description: "6,76$ / lb",
    });
    assert.equal(pricing.priceUnit, "100g");
    // Affichage d'origine conservé (le rapport le juge correct) : « 1,49 $ /100g ».
    assert.match(pricing.priceDisplay, /^1,49\u00A0\$ ?\/100\u00A0?g$/);
  });
});

describe("Audit §4.5 — nombre d'unités réel", () => {
  it("rasoirs Gillette Costco « paquet de 18 » à 51,99 $ : 2,89 $/u. (et non 10,40 $/u.)", () => {
    const u = parseNormalizedUnit(51.99, "Gillette fusion 5 paquet de 18", null, null, "Rabais instantané Costco de 13,00 $ en entrepôt");
    assert.ok(u);
    assert.equal(u.perUnit, 2.89);
    assert.equal(u.displayBadge, money("2,89 $/u."));
  });

  it("œufs Bonichoix « Calibre gros 18 » à 5,99 $ : 0,33 $/œuf (et non 0,50 $ sur 12)", () => {
    const u = inferStandardQuebecUnitInfo(5.99, "ŒUFS BLANCS LOVO OU BURNBRAE", "Calibre gros 18");
    assert.ok(u);
    assert.equal(u.quantity, 18);
    assert.equal(u.perUnit, 0.33);
  });

  it("capsules Tassimo Super C « 8-16 un. » à 5,96 $ : 0,37–0,75 $/u. (jamais 5,96 $/caps.)", () => {
    const u = parseNormalizedUnit(
      5.96,
      "capsules de café Tassimo | Tassimo coffee capsules",
      "Maxwell House, Nabob, Carte Noire, T-Disc 8-16 un., choix varié"
    );
    assert.ok(u);
    assert.equal(u.displayBadge, money("0,37–0,75 $/u."));
    assert.equal(u.perUnit, 0.75, "tri sur le cas le moins favorable");
    assert.equal(u.isEstimated, true);
  });

  it("café Tassimo Pasquier « 8 / 16 unités » à 9,99 $ : 0,62–1,25 $/u. (jamais 9,99 $/caps.)", () => {
    const u = parseNormalizedUnit(9.99, "Café en capsule Carte Noire, Maxwell House, Nabob ou Nabob Spécialité « Tassimo »", "8 / 16 unités", "/ch");
    assert.ok(u);
    assert.equal(u.displayBadge, money("0,62–1,25 $/u."));
  });
});

describe("Audit §4.5 — nombre d'unités : pas de faux compte", () => {
  it("« changeur de CD à 5 disques » n'a pas de prix par capsule", () => {
    const u = parseNormalizedUnit(702.75, "YAMAHA CHANGEUR DE CD À 5 DISQUES AVEC CHANGEMENT PLAY X");
    assert.equal(u?.perUnit ?? null, null);
    assert.doesNotMatch(u?.perContainerBadge ?? "", /caps/);
  });

  it("« Duo lingettes, 2 x 25 unités » à 24,49 $ = 50 lingettes, 0,49 $/u.", () => {
    const u = parseNormalizedUnit(
      24.49,
      "BIODERMA, Sensibio H2O, Duo lingettes eau micellaire démaquillante, 2 x 25 unités"
    );
    assert.ok(u);
    assert.equal(u.quantity, 50);
    assert.equal(u.perUnit, 0.49);
  });

  it("« rôtissoire ou paq. de 6 moules » : pas de prix à l'unité (le prix vaut aussi pour la rôtissoire)", () => {
    const u = parseNormalizedUnit(2.97, "Grande rotissoire ovale ou paq. de 6 moules carrés Titan Ultra");
    assert.equal(u?.perUnit ?? null, null);
  });

  it("« BOISSONS PEPSICO, 12X355 ML » garde « /can. » (comme avant)", () => {
    const u = parseNormalizedUnit(17, "BOISSONS PEPSICO | PEPSICO BEVERAGES, 12X355 ML");
    assert.ok(u);
    assert.equal(u.perContainerBadge, money("1,42 $/can."));
  });

  it("« Paq. de 3 poitrines de poulet » à 6,34 $ (vendu à la livre) : jamais 2,11 $/u.", () => {
    const u = parseNormalizedUnit(
      6.34,
      "Paq. de 3 poitrines de poulet frais désossées et sans peau Prime de Maple Leaf élevé sans antibiotiques"
    );
    assert.equal(u?.perUnit ?? null, null);
  });

  it("un ensemble d'outils reste un seul article (comme avant)", () => {
    const u = parseNormalizedUnit(241.99, "Ensemble de 3 couteaux - Classique");
    assert.equal(u?.perUnit ?? null, null);
  });
});

describe("Audit §4.5 — contenants inventés", () => {
  it("Costco « en entrepôt » ne fait plus de « /pot » (Therabreath 2 x 1 l)", () => {
    const u = parseNormalizedUnit(23.99, "Therabreath rince-bouche menthe 2 x 1 l", null, null, "Rabais instantané Costco de 6,00 $ en entrepôt");
    assert.ok(u);
    assert.doesNotMatch(u.perContainerBadge ?? "", /\/pot/);
    assert.equal(u.perContainerBadge, money("12,00 $/u."));
  });

  it("côtelettes Provigo « BOUT DE CÔTES » : 2,98 $/lb, jamais « /bout. »", () => {
    const u = parseNormalizedUnit(
      2.98,
      "CÔTELETTES DE LONGE DE PORC, COMBINAISON DE COUPES, PORTIONS SURLONGE ET BOUT DE CÔTES | PORK LOIN COMBINATION CHOPS SIRLOIN AND RIB PORTION",
      "AVEC OS, 6,57/KG",
      "lb"
    );
    assert.ok(u);
    assert.equal(u.displayBadge, money("2,98 $/lb"));
    assert.doesNotMatch(`${u.perContainerBadge ?? ""} ${u.secondaryBadge ?? ""}`, /bout\./);
  });

  it("un yogourt en pots garde « /pot »", () => {
    const u = parseNormalizedUnit(4.99, "Yogourt grec Oikos", "4 x 100 g pots");
    assert.ok(u);
    assert.match(u.perContainerBadge ?? "", /\/pot$/);
  });

  it("Super C « bout 12/341 ml » (abréviation sans point) garde « /bout. »", () => {
    const u = parseNormalizedUnit(
      17.99,
      "cooler léger Casal Domingo | Casal Domingo cooler light",
      "saveurs mélangées, cause, bout 12/341 ml"
    );
    assert.ok(u);
    assert.equal(u.perContainerBadge, money("1,50 $/bout."));
  });
});

describe("Audit §4.5 — poids ou volume aberrant : « Prix à vérifier »", () => {
  it("un poids déduit de plus de 5 kg est signalé, sans faux prix au 100 g", () => {
    const u = parseNormalizedUnit(4.5, "Collation fromage", "102 x 120 g");
    assert.ok(u);
    assert.equal(u.needsCheck, true);
    assert.equal(u.displayBadge, "Prix à vérifier");
    assert.notEqual(u.isEstimated, true, "jamais « ~Prix à vérifier »");
    assert.equal(u.per100g, null);
    assert.equal(u.perLb, null);
  });

  it("la carte d'un « Prix à vérifier » ne montre ni poids aberrant ni faux prix par unité", () => {
    const u = parseNormalizedUnit(4.5, "Collation fromage", "102 x 120 g");
    assert.ok(u?.needsCheck);
    assert.equal(formatPackSizeLabel(u), null, "jamais « 12,24 kg »");
    const anatomy = analyzeProductAnatomy({ name: "Collation fromage", description: "102 x 120 g", price: 4.5, unitInfo: u });
    assert.equal(anatomy.formatSummary, null, "jamais « 102 × 120 g »");
    assert.equal(anatomy.perContainerBadge, null, "jamais « 0,04 $/u. »");
  });

  it("« 11.00kg » lu comme un poids donnerait 0,01 $/100 g : signalé", () => {
    const u = parseNormalizedUnit(1.1, "Jambon cuit", "11.00kg");
    assert.ok(u);
    assert.equal(u.needsCheck, true);
    assert.equal(u.per100g, null);
  });

  it("lait « 104 L » : signalé (déchet d'extraction)", () => {
    const u = parseNormalizedUnit(9.79, "LAIT 2 % NUTRILAIT", "104 L");
    assert.ok(u);
    assert.equal(u.needsCheck, true);
    assert.equal(u.per100ml, null);
  });

  it("les vrais grands formats ne sont pas signalés (riz 10 kg, patates 50 lb, eau 24 x 500 ml)", () => {
    for (const [price, name, desc] of [
      [14.99, "Riz basmati", "10 kg"],
      [14.99, "Pommes de terre jaunes", "sac de 50 lb"],
      [2.99, "Eau de source", "24 x 500 ml"],
    ] as const) {
      const u = parseNormalizedUnit(price, name, desc);
      assert.ok(u, name);
      assert.notEqual(u.needsCheck, true, name);
      assert.ok((u.per100g ?? u.per100ml ?? 0) > 0, name);
    }
  });
});

describe("Audit §4.5 — « 1,52/2 L » = deux formats, jamais 52 × 2 L", () => {
  it("lait Lactantia (Maxi) « 1,52/2 L » : fourchette 0,24–0,32 $/100ml, rien à vérifier", () => {
    const u = parseNormalizedUnit(4.88, "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L", "certaines variétés");
    assert.ok(u);
    assert.notEqual(u.needsCheck, true);
    assert.equal(u.quantity, 1520);
    assert.equal(u.displayBadge, money("0,24–0,32 $/100ml"));
    assert.equal(u.secondaryBadge, "format variable 1,52–2 L");
    assert.equal(u.packCount ?? null, null);
  });

  it("jus Ocean Spray (Provigo) « 1,77/1,89 L » : 0,24–0,25 $/100ml", () => {
    const u = parseNormalizedUnit(
      4.5,
      "COCKTAIL OU JUS OCEAN SPRAY, 1,77/1,89 L OU COCKTAIL CLAMATO MOTT'S, 1,89 L | OCEAN SPRAY COCKTAIL OR JUICE"
    );
    assert.ok(u);
    assert.notEqual(u.needsCheck, true);
    assert.equal(u.displayBadge, money("0,24–0,25 $/100ml"));
  });

  it("Whiskas (Maxi) « 1,5/2 KG » : 0,35–0,47 $/100g", () => {
    const u = parseNormalizedUnit(7, "NOURRITURE SÈCHE POUR CHATS WHISKAS | DRY CAT FOOD, 1,5/2 KG");
    assert.ok(u);
    assert.notEqual(u.needsCheck, true);
    assert.equal(u.displayBadge, money("0,35–0,47 $/100g"));
  });

  it("crevettes « 16 - 20 PAR LB 1,36 KG » : 2,57 $/100g (jamais une fourchette 16–1,36 kg)", () => {
    const u = parseNormalizedUnit(34.99, "CREVETTES CRUES DU PACIFIQUE, 16 - 20 PAR LB 1,36 KG");
    assert.ok(u);
    assert.equal(u.displayBadge, money("2,57 $/100g"));
    assert.equal(u.quantity, 1360);
  });

  it("« 510/515 ML » : un seul prix quand les deux bouts s'arrondissent pareil", () => {
    const u = parseNormalizedUnit(3.49, "SOUPE CHUNKY | SOUP, 510/515 ML");
    assert.ok(u);
    assert.equal(u.displayBadge, money("0,68 $/100ml"));
    assert.equal(u.secondaryBadge, "format variable 510–515 ml");
  });

  it("lot « CHOCOLAT 400 G OU MERCI 210/250 G » : fourchette des deux produits (audit 11 déc. M2)", () => {
    const u = parseNormalizedUnit(7.98, "BARRES DE CHOCOLAT SUISSE PC™ 400 G OU CHOCOLAT MERCI 210/250 G | CHOCOLATE");
    assert.ok(u);
    assert.equal(u.displayBadge, money("2,00–3,80 $/100g"));
    assert.equal(u.secondaryBadge, "format variable 210–400 g");
  });

  it("un entier avant « / » reste un nombre de bouteilles : « 6/1,5 L » = 6 × 1,5 L", () => {
    const u = parseNormalizedUnit(4.99, "Eau de source Naya", "6/1,5 L");
    assert.ok(u);
    assert.equal(u.packCount, 6);
    assert.equal(u.quantity, 9000);
  });
});

describe("Audit §4.5 — formats écrits à la québécoise (fiches détaillées réelles)", () => {
  it("Super C « 2/100 g » = 2 paquets de 100 g : 4,50 $/100g (jamais « 2 $ le 100 g »)", () => {
    const u = parseNormalizedUnit(9, "prosciutto classique Irrésistible", "à l'italienne, 2/100 g");
    assert.ok(u);
    assert.equal(u.displayBadge, money("4,50 $/100g"));
    assert.equal(u.packCount, 2);
  });

  it("Adonis iögo « 16/100 g » à 6,47 $ : 0,40 $/100g et 0,40 $/pot", () => {
    const u = parseNormalizedUnit(6.47, "yogourt iögo", "16/100 g");
    assert.ok(u);
    assert.equal(u.displayBadge, money("0,40 $/100g"));
    assert.equal(u.perContainerBadge, money("0,40 $/pot"));
  });

  it("Tigre Géant « Emb. de 6 à 342 g » : 0,58 $/100g comme l'écrit le magasin (pas une fourchette 6–342 g)", () => {
    const u = parseNormalizedUnit(1.97, "Muffins anglais Giant Value", "Emb. de 6 à 342 g #567923 0.58/100 g", "CH.");
    assert.ok(u);
    assert.equal(u.displayBadge, money("0,58 $/100g"));
  });

  it("« BACON, 65 - 500 G » reste une vraie fourchette (jamais le seul cas favorable)", () => {
    const u = parseNormalizedUnit(8.99, "BACON, 65 - 500 G OU SAUCISSES DE PORC ET DE BŒUF", "CERTAINES VARIÉTÉS");
    assert.ok(u);
    assert.equal(u.displayBadge, money("1,80–13,83 $/100g"));
  });

  it("Metro papier hygiénique « 12 rouleaux doubles … 88-126 un. » : prix par rouleau (premier compte écrit)", () => {
    const u = parseNormalizedUnit(
      7.99,
      "PAPIER HYGIÉNIQUE SELECTION | SELECTION BATHROOM TISSUE",
      "12 rouleaux doubles, 8 rouleaux triples, papiers mouchoirs 6/88-126 un., choix varié reg. de 8,49 à 8,99"
    );
    assert.ok(u);
    assert.equal(u.perContainerBadge, money("0,67 $/roul."));
  });

  it("Costco « rouleaux Jumbo, 30 × 185 feuilles » : 30 rouleaux (1,10 $/roul.), jamais 185 « unités »", () => {
    const u = parseNormalizedUnit(32.99, "Charmin Ultra Doux - Papier hygiénique rouleaux Jumbo, 30 × 185 feuilles");
    assert.ok(u);
    assert.equal(u.quantity, 30);
    assert.equal(u.perContainerBadge, money("1,10 $/roul."));
  });

  it("une vraie caisse « 30 x 350 G » à 60 $ garde son prix (0,57 $/100g, 2,00 $/boîte)", () => {
    const u = parseNormalizedUnit(60, "宏源番石榴糖", "30 x 350 G", "boite");
    assert.ok(u);
    assert.notEqual(u.needsCheck, true);
    assert.equal(u.displayBadge, money("0,57 $/100g"));
  });
});

describe("Audit §4.5 — hors épicerie, une capacité n'est pas un contenu", () => {
  it("treuil « 8500 lb », bac « 74 L », sable « 20 KG » : aucun prix au 100 g, rien « à vérifier »", () => {
    for (const [price, name] of [
      [449.99, "Treuil avec câble en acier, 8500 lb. MOTOMASTER"],
      [10.79, "Bac de rangement avec couvercle 74 L."],
      [3.45, "MÉLANGE DE SABLE ET SEL 20 KG"],
      [87, "Mastercraft Bac de rangement robuste, 102 L. Empilable"],
      [9.99, "• 4 400 lb"],
      [279.99, "Glacière sur roulettes de 12 V, 40 L."],
    ] as const) {
      const u = parseNormalizedUnit(price, name);
      assert.equal(u?.per100g ?? null, null, name);
      assert.equal(u?.per100ml ?? null, null, name);
      assert.notEqual(u?.needsCheck, true, name);
    }
  });

  it("un vrai nombre d'unités reste lisible : anneaux d'arrimage « paquet de 10 » = 1,00 $/u.", () => {
    const u = parseNormalizedUnit(9.99, "Anneaux d'arrimage, 1 200 lb, paquet de 10");
    assert.ok(u);
    assert.equal(u.perUnit, 1);
    assert.equal(u.per100g, null);
  });

  it("une petite capacité hors épicerie n'a pas non plus de prix au 100 ml (bac de 25 L)", () => {
    const u = parseNormalizedUnit(9.99, "Bac de rangement Sterilite 25 L");
    assert.equal(u?.per100ml ?? null, null);
  });
});

describe("Audit §4.5 — Kim Phat : prix aberrants de Flipp", () => {
  it("« 2 pour 5088,00 $ » alors que le texte dit 3,99/CH : pas de prix (Voir circulaire)", () => {
    const pricing = resolveItemPricing({
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      merchant: "Kim Phat",
      rawPrice: "5088.0",
      prePriceText: "2 pour",
      description: "KIM PHAT 6 MCX - 240 G\n3,99/CH\nPANCAKES WITH GREEN BEANS",
    });
    assert.equal(pricing.price, null);
    assert.equal(pricing.priceDisplay, "Voir circulaire");
  });

  it("fiche détaillée : le « 5088 $ » rejeté ne revient pas par le prix brut du circulaire", () => {
    const detailPricing = resolveItemPricing({
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      merchant: "Kim Phat",
      rawPrice: "5088.00",
      prePriceText: "2 POUR",
      description: "KIM PHAT 6 MCX - 240 G 3,99/CH PANCAKES WITH GREEN BEANS",
    });
    assert.equal(detailPricing.priceRejected, true);
    const listing = {
      id: 1058231868,
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      merchant: "Kim Phat",
      price: 5088,
      priceDisplay: money("5088,00 $"),
      originalPrice: null,
      discountPercent: null,
      description: null,
      unitInfo: null,
    } as unknown as FlyerItem;
    const detail = {
      id: 1058231868,
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      description: "KIM PHAT 6 MCX - 240 G 3,99/CH PANCAKES WITH GREEN BEANS",
      ...detailPricing,
      unitInfo: null,
    } as unknown as EnrichedItemDetail;
    const merged = mergeItemWithDetail(listing, detail);
    assert.equal(merged.price, null);
    assert.equal(merged.priceDisplay, "Voir circulaire");
  });

  it("le vrai « 2 pour 6,99 $ » des mêmes galettes reste juste", () => {
    const pricing = resolveItemPricing({
      name: "GALETTES À LA PÂTE DE HARICOT VERT",
      merchant: "Kim Phat",
      rawPrice: "6.99",
      prePriceText: "2 POUR",
      description: "KIM PHAT 6 MCX - 240 G",
    });
    assert.equal(pricing.price, 3.5);
    assert.equal(pricing.priceDisplay, money("3,50 $/unité (2 pour 6,99 $)"));
  });

  it("la caisse d'échalotes à 30,99 $ dit « /CAISSE »", () => {
    const pricing = resolveItemPricing({
      name: "ÉCHALOTES PRODUIT DU MEXIQUE",
      merchant: "Kim Phat",
      rawPrice: "30.99",
      postPriceText: "/CAISSE",
      saleStory: "SPÉCIAL",
      description: "48 UN.",
    });
    assert.equal(pricing.price, 30.99);
    assert.match(pricing.priceDisplay, /caisse/i);
  });

  it("« Aussi … » ne montre jamais une variante sans prix", () => {
    assert.equal(
      priceVariantsLabel([
        { id: 1, price: null, priceDisplay: "Voir circulaire" },
        { id: 2, price: 30.99, priceDisplay: money("30,99 $ /CAISSE") },
      ]),
      `Aussi ${money("30,99 $ /CAISSE")} dans ce circulaire (autre format ou offre)`
    );
    assert.equal(priceVariantsLabel([{ id: 1, price: null, priceDisplay: "Voir circulaire" }]), null);
  });
});
