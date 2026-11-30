import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeBarcodeLookupResult } from "../barcode-lookup";
import {
  comparablePriceForSort,
  hasMixedPricingBases,
  sortCompareItems,
} from "../compare-sort";
import { isNonFoodMerchant, isNonFoodProductOrStore, isNonFoodProductText } from "../food-guard";
import {
  classifyAisle,
  detectFlyerTraps,
  formatPriceDisplay,
  inferStandardQuebecUnitInfo,
  parseNormalizedUnit,
} from "../pricing";
import { classifyProductIdentity, evaluateProductMatch } from "../product-matcher";
import { isStrictlyRelevantToQuery, passesFoodGuard } from "../query-relevance";
import type { FlyerItem } from "../types";

function item(overrides: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = overrides.price !== undefined ? overrides.price : 4.99;
  return {
    id: overrides.id ?? Math.floor(Math.random() * 1e6),
    flyerId: 1,
    merchant: overrides.merchant ?? "Maxi",
    name: overrides.name,
    brand: null,
    description: overrides.description ?? null,
    saleStory: null,
    price,
    originalPrice: overrides.originalPrice ?? null,
    priceDisplay: formatPriceDisplay(price, null, overrides.postPriceText ?? null),
    prePriceText: null,
    postPriceText: overrides.postPriceText ?? null,
    discountPercent: overrides.discountPercent ?? null,
    validFrom: null,
    validTo: null,
    imageUrl: null,
    cutoutImageUrl: null,
    merchantLogo: null,
    unitInfo:
      overrides.unitInfo !== undefined
        ? overrides.unitInfo
        : parseNormalizedUnit(price, overrides.name, overrides.description, overrides.postPriceText),
    aisle: classifyAisle(overrides.name, overrides.description),
    dietaryTags: [],
  } as unknown as FlyerItem;
}

describe("V3.5 Lot 1 — [P0-1] Scanneur : normalisation défensive /api/barcode", () => {
  it("garantit offers = [] sur une réponse d'erreur sans offers (crash Nutella 725g)", () => {
    const r = normalizeBarcodeLookupResult({ error: "Impossible de joindre la base" }, "0062020001204");
    assert.deepEqual(r.offers, []);
    assert.equal(r.found, false);
    assert.equal(r.code, "0062020001204");
    assert.match(r.error ?? "", /Impossible/);
  });

  it("résiste à null / HTML / types inattendus", () => {
    for (const bad of [null, undefined, "<html>", 42, { offers: "nope" }, { offers: [null, 3] }]) {
      const r = normalizeBarcodeLookupResult(bad, "12345678");
      assert.ok(Array.isArray(r.offers));
      assert.equal(r.offers.length, 0);
      assert.ok(r.error);
    }
  });

  it("conserve un résultat valide", () => {
    const r = normalizeBarcodeLookupResult(
      {
        found: true,
        code: "0062020001204",
        product: { name: "Nutella", brand: "Ferrero", quantity: "725 g", imageUrl: null, isHalalLabeled: false },
        offers: [item({ name: "Nutella 725 g", price: 6.99 })],
      },
      "0062020001204"
    );
    assert.equal(r.found, true);
    assert.equal(r.product?.name, "Nutella");
    assert.equal(r.offers.length, 1);
  });
});

describe("V3.5 Lot 1 — [P0-4] $/lb vs $/100 g (facteur 2,2×)", () => {
  const RATIO = 4.5359237;

  it("post_price_text « LB » sans barre oblique = prix à la livre (Super C poulet entier 2,85\u00A0$)", () => {
    const u = parseNormalizedUnit(2.85, "Poulet entier frais", "6,28\u00A0$/kg", "LB");
    assert.ok(u);
    assert.equal(u!.perLb, 2.85);
    assert.equal(u!.per100g, 0.63);
  });

  it("« LB - 6,28\u00A0$/kg » (lb avant l'équivalent /kg) → /lb", () => {
    const u = parseNormalizedUnit(2.85, "Poulet entier", "LB - 6,28\u00A0$/kg");
    assert.equal(u!.perLb, 2.85);
  });

  it("arbitrage par la valeur : description « (7,98\u00A0$/kg) » + prix 3,62 → 3,62\u00A0$/lb (Walmart)", () => {
    const u = parseNormalizedUnit(3.62, "Poitrine de poulet désossée", "(7,98\u00A0$/kg)");
    assert.equal(u!.perLb, 3.62);
    assert.equal(u!.per100g, 0.8);
  });

  it("« LBS » et 2,44\u00A0$ → 0,54\u00A0$/100 g (jamais 0,24\u00A0$/100 g)", () => {
    const u = parseNormalizedUnit(2.44, "Poulet entier frais", null, "LBS");
    assert.equal(u!.perLb, 2.44);
    assert.equal(u!.per100g, 0.54);
  });

  it("un vrai prix au kg reste au kg", () => {
    const u = parseNormalizedUnit(8.8, "Cuisses de poulet", "/kg");
    assert.equal(u!.per100g, 0.88);
    assert.equal(u!.perLb, 3.99);
  });

  it("« sac de 2 lb » est un poids (pas un prix à la livre)", () => {
    const u = parseNormalizedUnit(2.99, "Carottes sac de 2 lb");
    assert.equal(u!.rawUnit, "g");
    assert.equal(u!.quantity, 907);
  });

  it("invariant mathématique perLb / per100g ≈ 4,5359 pour tous les cas au poids", () => {
    const cases: Array<[number, ...string[]]> = [
      [2.85, "Poulet entier", "LB"],
      [3.62, "Poitrine", "(7,98\u00A0$/kg)"],
      [8.8, "Cuisses", "/kg"],
      [1.99, "Jambon tranché", "/100 g"],
      [4.99, "Poitrine de poulet", "/lb"],
      [5.49, "Bœuf haché mi-maigre", "12,10\u00A0$/kg", "LB"],
      [12.99, "Saumon", "1,5 kg"],
    ];
    for (const [price, ...parts] of cases) {
      const u = parseNormalizedUnit(price, ...parts);
      assert.ok(u && u.perLb && u.per100g, `unité manquante pour ${parts.join(" ")}`);
      assert.ok(Math.abs(u!.perLb! / u!.per100g! - RATIO) < 0.08, `ratio faux pour ${parts.join(" ")}`);
    }
  });

  it("piège « prix au 100 g » : jamais sur un savon, formulation neutre « équivaut à »", () => {
    const soap = detectFlyerTraps({ name: "Savon au beurre de karité Dove", price: 3.0, postPriceText: "/100 g" });
    assert.equal(soap.find((t) => t.type === "per_100g_illusion"), undefined);
    const ham = detectFlyerTraps({ name: "Jambon Toupie tranché", price: 2.99, postPriceText: "/100 g" });
    const trap = ham.find((t) => t.type === "per_100g_illusion");
    assert.ok(trap);
    assert.equal(trap!.severity, "info");
    assert.match(trap!.detail, /équivaut à 13,56\u00A0\$\/lb/);
    assert.doesNotMatch(trap!.detail, /en réalité/);
  });
});

describe("V3.5 Lot 1 — [P0-3] Garde non alimentaire & anti-faux-appariements", () => {
  it("détecte cosmétiques, instruments, ferme, jetables", () => {
    for (const t of [
      "REVLON baume à lèvres Super Lustrous beurre",
      "Rimmel rouge à lèvres",
      "Savon au beurre de karité",
      "Guitare Gibson Les Paul Standard crème au beurre",
      "Plumeur de poulets Yardworks",
      "Pain de suif pour oiseaux",
      "Gobelets en papier 50 un.",
      "Lego Duplo",
      "Chaîne zinguée 3/16 po",
    ]) {
      assert.equal(isNonFoodProductText(t), true, t);
    }
  });

  it("ne bloque pas les vrais aliments", () => {
    for (const t of [
      "Beurre Lactantia 454 g",
      "Poitrine de poulet désossée",
      "Pain tranché Villaggio",
      "Café moulu Maxwell House",
      "Légumes poêlés surgelés",
      "Nourriture pour bébé Heinz",
      "Lait 2 % Natrel 4 L",
    ]) {
      assert.equal(isNonFoodProductText(t), false, t);
    }
  });

  it("bannières non alimentaires", () => {
    assert.equal(isNonFoodMerchant("Home Hardware"), true);
    assert.equal(isNonFoodMerchant("Princess Auto"), true);
    assert.equal(isNonFoodMerchant("Long & McQuade"), true);
    assert.equal(isNonFoodMerchant("Subway"), true);
    assert.equal(isNonFoodMerchant("Maxi"), false);
    assert.equal(isNonFoodMerchant("Club Entrepôt"), false);
    assert.equal(isNonFoodProductOrStore({ name: "Poulet BBQ", merchant: "Subway" }), true);
  });

  it("classifyProductIdentity → non_food et incompatible avec le beurre laitier", () => {
    assert.equal(classifyProductIdentity({ name: "REVLON beurre à lèvres", price: 8.99 }).family, "non_food");
    const butter = { name: "Beurre Lactantia 454 g", price: 4.97, unitInfo: parseNormalizedUnit(4.97, "454 g") };
    const lipstick = { name: "REVLON Super Lustrous beurre", price: 8.99, merchant: "Pharmaprix" };
    assert.equal(evaluateProductMatch(butter, lipstick).compatible, false);
    const guitar = { name: "Gibson Les Paul crème au beurre", price: 5499, merchant: "Long & McQuade" };
    assert.equal(evaluateProductMatch(butter, guitar).compatible, false);
  });

  it("inferStandardQuebecUnitInfo ne fabrique plus 454 g sur Revlon / porc au beurre de pomme / babeurre", () => {
    assert.equal(inferStandardQuebecUnitInfo(8.99, "REVLON beurre"), null);
    assert.equal(inferStandardQuebecUnitInfo(6.99, "Filet de porc au beurre de pomme"), null);
    assert.equal(inferStandardQuebecUnitInfo(3.49, "Neilson lait de beurre"), null);
    assert.ok(inferStandardQuebecUnitInfo(4.97, "Beurre Lactantia")?.isEstimated);
  });

  it("Précision stricte « beurre » → beurre laitier seulement", () => {
    const keep = item({ name: "Beurre Lactantia 454 g", price: 4.97 });
    const garlic = item({ name: "Beurre à l'ail Compliments 125 g", price: 2.49 });
    const buttermilk = item({ name: "Neilson lait de beurre 1 L", price: 2.99 });
    const revlon = item({ name: "REVLON beurre Super Lustrous", price: 8.99, merchant: "Pharmaprix" });
    assert.equal(isStrictlyRelevantToQuery(keep, "beurre"), true);
    assert.equal(isStrictlyRelevantToQuery(garlic, "beurre"), false);
    assert.equal(isStrictlyRelevantToQuery(buttermilk, "beurre"), false);
    assert.equal(isStrictlyRelevantToQuery(revlon, "beurre"), false);
  });

  it("« poulet » : garde par défaut retire plumeur / aliments pour poulets / Subway", () => {
    assert.equal(passesFoodGuard(item({ name: "Plumeur de poulets", price: 989.99, merchant: "Princess Auto" }), "poulet"), false);
    assert.equal(passesFoodGuard(item({ name: "Aliments pour poulets 20 kg", price: 21.99 }), "poulet"), false);
    assert.equal(passesFoodGuard(item({ name: "Sous-marin poulet", merchant: "Subway" }), "poulet"), false);
    assert.equal(passesFoodGuard(item({ name: "Poitrines de poulet", postPriceText: "/lb" }), "poulet"), true);
    assert.equal(
      isStrictlyRelevantToQuery(item({ name: "Soupe poulet et nouilles Campbell's", price: 1.29 }), "poulet"),
      false
    );
  });

  it("« pain », « lait », « café » : exclusions par intention", () => {
    assert.equal(isStrictlyRelevantToQuery(item({ name: "Pain de suif pour oiseaux", price: 1.47 }), "pain"), false);
    assert.equal(isStrictlyRelevantToQuery(item({ name: "Pain tranché blanc Villaggio", price: 2.99 }), "pain"), true);
    assert.equal(isStrictlyRelevantToQuery(item({ name: "Lait de coco Thai Kitchen 400 ml", price: 0.89 }), "lait"), false);
    assert.equal(isStrictlyRelevantToQuery(item({ name: "Lait 2 % Natrel 4 L", price: 6.49 }), "lait"), true);
    assert.equal(isStrictlyRelevantToQuery(item({ name: "Gobelets à café 50 un.", price: 3.99 }), "café"), false);
  });

  it("une recherche non alimentaire n'est pas filtrée", () => {
    assert.equal(passesFoodGuard(item({ name: "Savon à vaisselle Dawn" }), "savon"), true);
  });

  it("Ritz ≠ Triscuit (familles de craquelins distinctes)", () => {
    const ritz = { name: "Craquelins Ritz 200 g", price: 3.49 };
    const triscuit = { name: "Craquelins Triscuit originaux 200 g", price: 3.29 };
    assert.equal(classifyProductIdentity(ritz).family, "crackers_buttery");
    assert.equal(classifyProductIdentity(triscuit).family, "crackers_wholegrain");
    assert.equal(evaluateProductMatch(ritz, triscuit).compatible, false);
  });
});

describe("V3.5 Lot 1 — [P0-2] Tri du comparateur sans mélange d'unités", () => {
  const simili = item({ id: 1, name: "Poulet tranché", price: 1.99, postPriceText: "/100 g" });
  const breasts = item({ id: 2, name: "Poitrines de poulet", price: 2.09, postPriceText: "LB" });
  const bulk = item({ id: 3, name: "Poitrines de poulet surgelées 4 kg", price: 58 });
  const drum = item({ id: 4, name: "Pilons de poulet", price: 2.63, postPriceText: "/lb" });
  const noUnit = item({ id: 5, name: "Poulet BBQ", price: 9.99, unitInfo: null });

  it("prix croissant : 1,99\u00A0$/100 g (= 9,03\u00A0$/lb) ne passe jamais devant 2,09\u00A0$/lb", () => {
    assert.equal(comparablePriceForSort(simili), 9.03);
    const sorted = sortCompareItems([simili, breasts], "price").map((i) => i.id);
    assert.deepEqual(sorted, [2, 1]);
  });

  it("prix au 100 g : pilon 2,63\u00A0$/lb (0,58\u00A0$/100 g) avant 2,20\u00A0$/100 g ; sans format en dernier", () => {
    const pricey = item({ id: 6, name: "Escalopes de poulet", price: 2.2, postPriceText: "/100 g" });
    const sorted = sortCompareItems([noUnit, pricey, drum, bulk], "unit").map((i) => i.id);
    assert.deepEqual(sorted, [drum.id, bulk.id, pricey.id, noUnit.id]);
  });

  it("tri par note /10 décroissante", () => {
    const deal = item({ id: 7, name: "Beurre Lactantia 454 g", price: 3.99, originalPrice: 7.49, discountPercent: 47 });
    const meh = item({ id: 8, name: "Beurre Lactantia 454 g", price: 7.29 });
    assert.deepEqual(sortCompareItems([meh, deal], "score").map((i) => i.id), [7, 8]);
  });

  it("détecte les formats mélangés (vendu au poids + emballages)", () => {
    assert.equal(hasMixedPricingBases([simili, bulk]), true);
    assert.equal(hasMixedPricingBases([simili, breasts]), false);
  });
});
