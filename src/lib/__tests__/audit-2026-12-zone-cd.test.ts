// Audit 16 déc. 2026 — correctifs zones C (métier) et D (interface), volet bibliothèque :
// 4.C1 Scanner (annonce vs cartes listées), 4.C2 halal tapé (volet client), 5.C1 facettes,
// 5.C2 prix membre « sans carte », 5.D4 tri Aubaines persisté, 5.D5 Planificateur fantôme,
// 5.D6 circulaires jumelles, 5.D7 accents de bannières.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateBarcodePromoVerdict,
  type ScannedProductProfile,
} from "../barcode-matcher";
import { classifyAisle, formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import { buildRefinementSteps, filterItemsByRefinements } from "../search-taxonomy";
import { buildOfferPriceDisplay } from "../offer-pricing";
import { queryForcesHalal } from "../compare-view";
import { readPromosSort, writePromosSort } from "../compare-prefs";
import { planForRemainingStaples } from "../planner-engine";
import { buildFlyerOptions, dedupeFlyerSummariesById } from "../dedupe";
import { canonicalizeQuebecMerchant } from "../product-matcher";
import type { FlyerItem, FlyerSummary } from "../types";

function makeOffer(overrides: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = overrides.price !== undefined ? overrides.price : 4.99;
  return {
    id: overrides.id ?? Math.floor(Math.random() * 1e6),
    flyerId: overrides.flyerId ?? 101,
    merchant: overrides.merchant ?? "Maxi",
    merchantLogo: null,
    name: overrides.name,
    brand: overrides.brand ?? null,
    description: overrides.description ?? null,
    saleStory: overrides.saleStory ?? null,
    price,
    originalPrice: overrides.originalPrice ?? null,
    priceDisplay:
      overrides.priceDisplay ?? formatPriceDisplay(price, null, overrides.postPriceText ?? null),
    prePriceText: null,
    postPriceText: overrides.postPriceText ?? null,
    cutoutImageUrl: null,
    validFrom: overrides.validFrom ?? "2026-12-03T05:00:00+00:00",
    validTo: overrides.validTo ?? "2026-12-10T04:59:59+00:00",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: overrides.aisle ?? classifyAisle(overrides.name, overrides.description),
    normalizedKey: overrides.name.toLowerCase(),
    unitInfo:
      overrides.unitInfo !== undefined
        ? overrides.unitInfo
        : parseNormalizedUnit(price, overrides.name, overrides.description, overrides.postPriceText),
    discountPercent: overrides.discountPercent ?? null,
  };
}

describe("Zone C/D — 4.C1 Scanner : l'annonce ne dépasse jamais les cartes listées sans le dire", () => {
  const product: ScannedProductProfile = {
    name: "Filet De Poulet",
    englishName: "Chicken Breast Fillets",
    brand: "Flamingo",
    quantity: "",
    imageUrl: null,
    isHalalLabeled: false,
    source: "Open Food Facts Canada",
    isFood: true,
  };
  const NOW = new Date("2026-12-06T20:00:00Z");

  it("17 exactes actives → 15 cartes listées ET libellé explicite « 15 promos affichées sur 17 »", () => {
    const offers: FlyerItem[] = Array.from({ length: 17 }, (_, i) =>
      makeOffer({
        id: 1000 + i,
        flyerId: 200 + i,
        merchant: `Bannière ${i}`,
        name: "BOUCHÉES OU FILETS DE POULET PANÉ FLAMINGO | BREADED CHICKEN BITES OR FILLETS, 600/750 g",
        price: 10.88 - i * 0.1,
      })
    );
    const { annotatedOffers, verdict } = evaluateBarcodePromoVerdict(product, offers, NOW);
    assert.equal(verdict.exactActiveCount, 17);
    assert.equal(annotatedOffers.length, 15);
    assert.match(verdict.subtext, /15 promos affichées sur 17/);
  });

  it("≤ 15 promos → aucun libellé de coupure (l'annonce = les cartes)", () => {
    const offers: FlyerItem[] = Array.from({ length: 3 }, (_, i) =>
      makeOffer({
        id: 3000 + i,
        flyerId: 300 + i,
        merchant: `Bannière ${i}`,
        name: "BOUCHÉES OU FILETS DE POULET PANÉ FLAMINGO | BREADED CHICKEN BITES OR FILLETS, 600/750 g",
        price: 10.88,
      })
    );
    const { annotatedOffers, verdict } = evaluateBarcodePromoVerdict(product, offers, NOW);
    assert.equal(annotatedOffers.length, 3);
    assert.doesNotMatch(verdict.subtext, /affichées sur/);
  });
});

describe("Zone C/D — 5.C1 facettes : seau « Non précisé » pour os, peau et préparation", () => {
  // 4 désossées sans peau, 3 avec os, 3 sans mention d'os ni de peau.
  const items: FlyerItem[] = [
    ...Array.from({ length: 4 }, (_, i) =>
      makeOffer({ id: 10 + i, name: "POITRINE DE POULET DÉSOSSÉE SANS PEAU" })
    ),
    ...Array.from({ length: 3 }, (_, i) =>
      makeOffer({ id: 20 + i, name: "POITRINE DE POULET AVEC OS AVEC PEAU" })
    ),
    ...Array.from({ length: 3 }, (_, i) => makeOffer({ id: 30 + i, name: "POITRINES DE POULET FRAIS" })),
  ];

  it("facette os : somme des compteurs = 10 cartes, dont « Non précisé » (unknown) = 3", () => {
    const steps = buildRefinementSteps(items, {});
    const bone = steps.find((s) => s.key === "boneStyle");
    assert.ok(bone, "la facette os doit être proposée");
    assert.equal(
      bone.options.reduce((sum, o) => sum + o.count, 0),
      items.length
    );
    const unspecified = bone.options.find((o) => o.value === "unknown");
    assert.ok(unspecified);
    assert.equal(unspecified.count, 3);
    assert.equal(unspecified.label, "Non précisé");
  });

  it("facette peau : somme des compteurs = 10 cartes, dont « Non précisé » (unknown) = 3", () => {
    const steps = buildRefinementSteps(items, {});
    const skin = steps.find((s) => s.key === "skinStyle");
    assert.ok(skin, "la facette peau doit être proposée");
    assert.equal(
      skin.options.reduce((sum, o) => sum + o.count, 0),
      items.length
    );
    const unspecified = skin.options.find((o) => o.value === "unknown");
    assert.ok(unspecified);
    assert.equal(unspecified.count, 3);
    assert.equal(unspecified.label, "Non précisé");
  });

  it("facette préparation : somme des compteurs = nombre de cartes (seau « other » compris)", () => {
    // 6 frais + 2 charcuterie + 2 articles hors viande (prepForm « other ») : part viande 80 %.
    const mixed: FlyerItem[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        makeOffer({ id: 40 + i, name: "POITRINE DE POULET DÉSOSSÉE SANS PEAU" })
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        makeOffer({ id: 50 + i, name: "POULET TRANCHÉ CHARCUTERIE" })
      ),
      ...Array.from({ length: 2 }, (_, i) => makeOffer({ id: 60 + i, name: "BEURRE SALÉ 454 g" })),
    ];
    const steps = buildRefinementSteps(mixed, {});
    const prep = steps.find((s) => s.key === "prepForm");
    assert.ok(prep, "la facette préparation doit être proposée");
    assert.equal(
      prep.options.reduce((sum, o) => sum + o.count, 0),
      mixed.length
    );
    const other = prep.options.find((o) => o.value === "other");
    assert.ok(other, "le seau « other » doit être une option sélectionnable");
    assert.equal(other.count, 2);
    assert.equal(other.label, "Non précisé");
    assert.equal(filterItemsByRefinements(mixed, { prepForm: "other" }).length, 2);
  });

  it("choisir « Non précisé » (os) ne garde que les 3 sans mention — rien ne disparaît en silence", () => {
    const kept = filterItemsByRefinements(items, { boneStyle: "unknown" });
    assert.equal(kept.length, 3);
    const boneless = filterItemsByRefinements(items, { boneStyle: "boneless" });
    assert.equal(boneless.length, 4);
  });
});

describe("Zone C/D — 5.C2 prix membre : le montant sans carte est libellé", () => {
  it("buildOfferPriceDisplay ajoute « sans carte » au second montant", () => {
    const display = buildOfferPriceDisplay({
      price: 1.97,
      priceUnit: "lb",
      member: { programLabel: "Scène+", nonMemberPrice: 2.49 },
      multiBuy: null,
    });
    assert.match(display, /\(Scène\+\)/);
    assert.match(display, /sans carte$/);
    assert.ok(display.indexOf("2,49") < display.indexOf("sans carte"));
  });

  it("sans prix membre, aucun « sans carte » parasite", () => {
    const display = buildOfferPriceDisplay({
      price: 3.99,
      priceUnit: null,
      member: null,
      multiBuy: null,
    });
    assert.doesNotMatch(display, /sans carte/);
  });
});

describe("Zone C/D — 4.C2 (client) : une requête tapée contenant « halal » est détectée", () => {
  it("« poulet halal » et « halal » forcent le halal ; « poulet » non", () => {
    assert.equal(queryForcesHalal("poulet halal"), true);
    assert.equal(queryForcesHalal("Bœuf haché HALAL"), true);
    assert.equal(queryForcesHalal("poulet"), false);
    assert.equal(queryForcesHalal("challah"), false);
  });
});

describe("Zone C/D — 5.D4 tri des Aubaines persisté sur l'appareil", () => {
  function fakeStorage() {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
  }

  it("le tri écrit se relit après « rechargement » ; une valeur inconnue retombe sur le défaut", () => {
    const storage = fakeStorage();
    assert.equal(readPromosSort("score", storage), "score");
    writePromosSort("discount", storage);
    assert.equal(readPromosSort("score", storage), "discount");
    writePromosSort("nimporte-quoi", storage);
    assert.equal(readPromosSort("score", storage), "discount");
  });
});

describe("Zone C/D — 5.D5 Planificateur : retirer le dernier incontournable efface le plan", () => {
  it("planForRemainingStaples : 0 restant → null ; sinon le plan est conservé", () => {
    const plan = { results: [1, 2] };
    assert.equal(planForRemainingStaples(plan, 0), null);
    assert.equal(planForRemainingStaples(plan, 2), plan);
    assert.equal(planForRemainingStaples(null, 0), null);
  });
});

describe("Zone C/D — 5.D6 circulaires jumelles différenciées et accessibles", () => {
  function makeSummary(overrides: Partial<FlyerSummary> & { id: number }): FlyerSummary {
    return {
      merchant: "Super C",
      merchantId: 42,
      merchantLogo: null,
      name: "Circulaire de la semaine",
      validFrom: "2026-12-03",
      validTo: "2026-12-09",
      availableFrom: "2026-12-03",
      categories: [],
      thumbnailUrl: null,
      path: null,
      width: 0,
      height: 0,
      resolutions: [],
      postalCode: "H1G 2T4",
      status: "active",
      isMajorQuebecGrocery: true,
      ...overrides,
    };
  }

  it("deux circulaires même type/titre/dates mais id distincts survivent à la déduplication par id", () => {
    const twins = [makeSummary({ id: 11 }), makeSummary({ id: 22 })];
    const kept = dedupeFlyerSummariesById([...twins, twins[0]]);
    assert.deepEqual(
      kept.map((f) => f.id),
      [11, 22]
    );
  });

  it("buildFlyerOptions différencie les jumelles (« circulaire n° 1 / n° 2 »)", () => {
    const options = buildFlyerOptions([makeSummary({ id: 11 }), makeSummary({ id: 22 })]);
    assert.equal(options.length, 2);
    assert.notEqual(options[0].label, options[1].label);
    assert.match(options[0].label, /circulaire n° 1/);
    assert.match(options[1].label, /circulaire n° 2/);
  });
});

describe("Zone C/D — 5.D7 accents des noms de bannières restaurés (cas évidents seulement)", () => {
  it("« Marche C&T » → « Marché C&T », « Supermarche PA » → « Supermarché PA »", () => {
    assert.equal(canonicalizeQuebecMerchant("Marche C&T"), "Marché C&T");
    assert.equal(canonicalizeQuebecMerchant("Supermarche PA"), "Supermarché PA");
    assert.equal(canonicalizeQuebecMerchant("Marché C&T"), "Marché C&T");
    // Un nom inconnu reste tel quel : aucune correction inventée.
    assert.equal(canonicalizeQuebecMerchant("Depanneur Chez Bob"), "Depanneur Chez Bob");
  });
});
