import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseNormalizedUnit } from "../pricing";
import {
  buildComparisonSearchQueries,
  canonicalizeQuebecMerchant,
  classifyProductIdentity,
  evaluateProductMatch,
  extractBrand,
} from "../product-matcher";

describe("product-matcher.ts — Quebec cross-brand vs same-brand precision matching", () => {
  it("canonicalizes duplicate Quebec banner aliases (Shoppers/Pharmaprix, Giant Tiger/Tigre Géant)", () => {
    assert.equal(canonicalizeQuebecMerchant("Shoppers Drug Mart"), "Pharmaprix");
    assert.equal(canonicalizeQuebecMerchant("Giant Tiger"), "Tigre Géant");
    assert.equal(canonicalizeQuebecMerchant("Wholesale Club"), "Club Entrepôt");
    assert.equal(canonicalizeQuebecMerchant("Super C"), "Super C");
  });

  it("compares dairy butter across ALL Quebec brands while excluding garlic, vegan, organic, and peanut butter", () => {
    const gayLea = {
      name: "Beurre Gay Lea",
      description: "454 g",
      price: 4.88,
      unitInfo: parseNormalizedUnit(4.88, "Beurre Gay Lea", "454 g"),
    };

    const queries = buildComparisonSearchQueries(gayLea.name, null, gayLea.description);
    assert.ok(queries.includes("beurre"), `Expected generic 'beurre' query, got ${JSON.stringify(queries)}`);

    const lactantia = evaluateProductMatch(gayLea, {
      name: "Beurre salé Lactantia",
      description: "454 g",
      price: 4.99,
      unitInfo: parseNormalizedUnit(4.99, "Beurre salé Lactantia", "454 g"),
    });
    assert.equal(lactantia.compatible, true);
    assert.equal(lactantia.isSameBrand, false);
    assert.equal(lactantia.formatDiffers, false);

    const compliments = evaluateProductMatch(gayLea, {
      name: "BEURRE COMPLIMENTS",
      description: "454 g",
      price: 4.77,
      unitInfo: parseNormalizedUnit(4.77, "BEURRE COMPLIMENTS", "454 g"),
    });
    assert.equal(compliments.compatible, true);
    assert.equal(compliments.isSameBrand, false);

    const sameBrand = evaluateProductMatch(gayLea, {
      name: "Beurre non salé Gay Lea",
      description: "454 g",
      price: 5.29,
      unitInfo: parseNormalizedUnit(5.29, "Beurre non salé Gay Lea", "454 g"),
    });
    assert.equal(sameBrand.compatible, true);
    assert.equal(sameBrand.isSameBrand, true);

    // Strictly reject garlic butter, vegan butter, organic 250g butter, peanut butter, croissants
    const garlic = evaluateProductMatch(gayLea, {
      name: "Beurre à l'ail et fines herbes Lactantia 125 g",
      price: 3.49,
      unitInfo: parseNormalizedUnit(3.49, "Beurre à l'ail Lactantia 125 g"),
    });
    assert.equal(garlic.compatible, false);

    const vegan = evaluateProductMatch(gayLea, {
      name: "Beurre végétal à base de plantes Becel 454 g",
      price: 4.99,
      unitInfo: parseNormalizedUnit(4.99, "Beurre végétal Becel 454 g"),
    });
    assert.equal(vegan.compatible, false);

    const organic = evaluateProductMatch(gayLea, {
      name: "Beurre biologique Natrel 250 g",
      price: 6.99,
      unitInfo: parseNormalizedUnit(6.99, "Beurre biologique Natrel 250 g"),
    });
    assert.equal(organic.compatible, false);

    const peanut = evaluateProductMatch(gayLea, {
      name: "Beurre d'arachide crémeux Kraft 1 kg",
      price: 5.99,
      unitInfo: parseNormalizedUnit(5.99, "Beurre d'arachide Kraft 1 kg"),
    });
    assert.equal(peanut.compatible, false);

    const buttermilk = evaluateProductMatch(gayLea, {
      name: "NEILSON LAIT DE BEURRE",
      description: "1 L",
      price: 2.49,
      unitInfo: parseNormalizedUnit(2.49, "NEILSON LAIT DE BEURRE", "1 L"),
    });
    assert.equal(buttermilk.compatible, false, "Buttermilk (lait de beurre) must NEVER compare to butter!");
  });

  it("NEVER compares breaded frozen chicken nuggets/strips to raw fresh chicken breast strips", () => {
    const laCageNuggets = {
      name: "Lanières ou pépites de poulet panées La Cage",
      description: "600 g",
      price: 9.99,
      unitInfo: parseNormalizedUnit(9.99, "Lanières ou pépites de poulet panées La Cage", "600 g"),
    };

    const targetId = classifyProductIdentity(laCageNuggets);
    assert.equal(targetId.family, "chicken_breaded_frozen");
    assert.equal(targetId.brand?.label, "La Cage");

    // Must match competing breaded frozen nuggets/strips
    const flamingoNuggets = evaluateProductMatch(laCageNuggets, {
      name: "Pépites ou lanières de poulet panées Flamingo",
      description: "700 g",
      price: 8.99,
      unitInfo: parseNormalizedUnit(8.99, "Pépites de poulet Flamingo 700 g"),
    });
    assert.equal(flamingoNuggets.compatible, true);
    assert.equal(flamingoNuggets.isSameBrand, false);

    // Must STRICTLY REJECT IGA raw fresh chicken breast strips sold /lb (screenshot #4 bug!)
    const rawFreshStrips = evaluateProductMatch(laCageNuggets, {
      name: "ESCALOPES OU LANIÈRES DE POITRINE DE POULET FRAIS",
      postPriceText: "/lb",
      price: 8.49,
      unitInfo: parseNormalizedUnit(8.49, "ESCALOPES OU LANIÈRES DE POITRINE DE POULET FRAIS", null, "/lb"),
    });
    assert.equal(rawFreshStrips.compatible, false, "Raw fresh chicken breast strips must NOT match frozen breaded nuggets");

    // Must STRICTLY REJECT deli sliced chicken and chicken wings
    const deli = evaluateProductMatch(laCageNuggets, {
      name: "Poitrine de poulet rôtie tranchée Maple Leaf 175 g",
      price: 5.99,
      unitInfo: parseNormalizedUnit(5.99, "Poitrine de poulet tranchée 175 g"),
    });
    assert.equal(deli.compatible, false);

    const wings = evaluateProductMatch(laCageNuggets, {
      name: "Ailes de poulet épicées Flamingo 550 g",
      price: 9.99,
      unitInfo: parseNormalizedUnit(9.99, "Ailes de poulet Flamingo 550 g"),
    });
    assert.equal(wings.compatible, false);
  });

  it("compares Tropicana 325 ml vs 1,36 L vs 2,63 L via $/100ml and flags formatDiffers", () => {
    const metroSmall = {
      name: "JUS RÉFRIGÉRÉ TROPICANA",
      description: "325 ml",
      price: 2.0,
      unitInfo: parseNormalizedUnit(2.0, "JUS RÉFRIGÉRÉ TROPICANA", "325 ml"),
    };
    const superCLarge = {
      name: "JUS RÉFRIGÉRÉ TROPICANA",
      description: "1,36 L",
      price: 3.97,
      unitInfo: parseNormalizedUnit(3.97, "JUS RÉFRIGÉRÉ TROPICANA", "1,36 L"),
    };
    const walmartJumbo = {
      name: "Jus d'orange pur Tropicana",
      description: "2,63 l",
      price: 7.97,
      unitInfo: parseNormalizedUnit(7.97, "Jus d'orange pur Tropicana", "2,63 l"),
    };
    const lemonade = {
      name: "Limonade aux fraises Simply",
      description: "1,54 L",
      price: 3.49,
      unitInfo: parseNormalizedUnit(3.49, "Limonade aux fraises Simply", "1,54 L"),
    };

    const mLarge = evaluateProductMatch(metroSmall, superCLarge);
    assert.equal(mLarge.compatible, true);
    assert.equal(mLarge.isSameBrand, true);
    assert.equal(mLarge.formatDiffers, true);

    const mJumbo = evaluateProductMatch(metroSmall, walmartJumbo);
    assert.equal(mJumbo.compatible, true);
    assert.equal(mJumbo.isSameBrand, true);
    assert.equal(mJumbo.formatDiffers, true);

    const mLemonade = evaluateProductMatch(metroSmall, lemonade);
    assert.equal(mLemonade.compatible, false);
  });

  it("does not misidentify 'variétés sélectionnées' as the Selection house brand", () => {
    assert.equal(extractBrand("Pâtes alimentaires variétés sélectionnées"), null);
    assert.equal(extractBrand("Beurre Selection 454 g")?.label, "Selection");
  });
});
