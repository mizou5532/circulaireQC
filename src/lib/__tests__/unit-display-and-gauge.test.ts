/**
 * Tests TDD — Uniformité des unités au poids ($/100g ↔ $/lb) partout dans l'appli
 * et jauge « Position du prix » normalisée au prix comparable (ne plus mélanger $/lb et sacs 1,36 kg).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../appearance";
import { cheapestOfferSummary, unitSortGroupLabel } from "../compare-sort";
import {
  cheaperElsewhereSentence,
  listedComparableRange,
  summaryForShownOffers,
} from "../listed-offers";
import { compareOfferToReference, offerPeekFromFlyerItem } from "../offer-navigation";
import {
  adaptWeightTextInSentence,
  convertWeightBadgeText,
  formatPriceDisplay,
  formatSecondaryUnitBadge,
  formatUnitBadge,
  parseNormalizedUnit,
  weightMetricValue,
} from "../pricing";
import type { FlyerItem, NormalizedUnitInfo } from "../types";

const NB = "\u00A0";

function makeItem(
  id: number,
  merchant: string,
  name: string,
  price: number | null,
  extra: {
    description?: string | null;
    postPriceText?: string | null;
    originalPrice?: number | null;
    isRebateOnly?: boolean;
    unitInfo?: NormalizedUnitInfo | null;
  } = {}
): FlyerItem {
  const unitInfo =
    extra.unitInfo !== undefined
      ? extra.unitInfo
      : price !== null && !extra.isRebateOnly
        ? parseNormalizedUnit(price, name, extra.description ?? null, extra.postPriceText ?? null)
        : null;
  return {
    id,
    flyerId: 100 + id,
    merchant,
    name,
    brand: null,
    description: extra.description ?? null,
    saleStory: null,
    price,
    originalPrice: extra.originalPrice ?? null,
    priceDisplay: formatPriceDisplay(price, null, extra.postPriceText ?? null),
    prePriceText: null,
    postPriceText: extra.postPriceText ?? null,
    cutoutImageUrl: null,
    validFrom: "2026-12-03T00:00:00Z",
    validTo: "2026-12-09T23:59:59Z",
    left: 0,
    right: 100,
    top: 100,
    bottom: 0,
    aisle: "Fruits & légumes",
    normalizedKey: name.toLowerCase(),
    unitInfo,
    discountPercent:
      price !== null && extra.originalPrice && extra.originalPrice > price
        ? Math.round(((extra.originalPrice - price) / extra.originalPrice) * 100)
        : null,
    isRebateOnly: extra.isRebateOnly,
  };
}

// Cas exact de la capture utilisateur : Oranges navel dans Mes Favoris
const ORANGES_SUPER_C = makeItem(1, "Super C", "oranges navel | navel oranges", 2.88, {
  description: "1,36 kg",
  originalPrice: 4.99,
});
const ORANGES_EURO = makeItem(2, "Euro Marche", "NAVEL ORANGES FROM SPAIN", 3.99, {
  description: "1,36 kg",
  postPriceText: "/ch.",
});
const ORANGES_PROVIGO = makeItem(3, "Provigo", "ORANGE NAVEL SANS PÉPINS | ORANGE SEEDLESS NAVEL", 1.88, {
  postPriceText: "/lb",
});
const ORANGES_BTRUST = makeItem(4, "Btrust Supermarket", "Oranges Navel Blue Jay", 1.98, {
  postPriceText: "/lb",
});
const ORANGES_ALL = [ORANGES_SUPER_C, ORANGES_EURO, ORANGES_PROVIGO, ORANGES_BTRUST];

describe("Unité de comparaison au poids — formatUnitBadge ($/100g ↔ $/lb)", () => {
  it("affiche toutes les offres d'oranges navel en $/100g par défaut (y compris Provigo et Btrust vendus /lb)", () => {
    assert.equal(formatUnitBadge(ORANGES_SUPER_C.unitInfo, "100g"), `0,21${NB}$/100g`);
    assert.equal(formatUnitBadge(ORANGES_EURO.unitInfo, "100g"), `0,29${NB}$/100g`);
    assert.equal(formatUnitBadge(ORANGES_PROVIGO.unitInfo, "100g"), `0,41${NB}$/100g`);
    assert.equal(formatUnitBadge(ORANGES_BTRUST.unitInfo, "100g"), `0,44${NB}$/100g`);
  });

  it("bascule TOUTES les offres d'oranges navel en $/lb lorsque l'utilisateur choisit $/lb", () => {
    assert.equal(formatUnitBadge(ORANGES_SUPER_C.unitInfo, "lb"), `0,96${NB}$/lb`);
    assert.equal(formatUnitBadge(ORANGES_EURO.unitInfo, "lb"), `1,33${NB}$/lb`);
    assert.equal(formatUnitBadge(ORANGES_PROVIGO.unitInfo, "lb"), `1,88${NB}$/lb`);
    assert.equal(formatUnitBadge(ORANGES_BTRUST.unitInfo, "lb"), `1,98${NB}$/lb`);
  });

  it("garde toujours le badge secondaire complémentaire dans l'ordre cohérent", () => {
    assert.equal(formatSecondaryUnitBadge(ORANGES_SUPER_C.unitInfo, "100g"), `0,96${NB}$/lb`);
    assert.equal(formatSecondaryUnitBadge(ORANGES_PROVIGO.unitInfo, "100g"), `1,88${NB}$/lb`);
    assert.equal(formatSecondaryUnitBadge(ORANGES_SUPER_C.unitInfo, "lb"), `0,21${NB}$/100g`);
    assert.equal(formatSecondaryUnitBadge(ORANGES_PROVIGO.unitInfo, "lb"), `0,41${NB}$/100g`);
  });

  it("convertit correctement une fourchette de poids variable (ex. 400–454 g) dans les deux unités", () => {
    const varWeight = parseNormalizedUnit(4.99, "Fromage cheddar 400-454 g");
    assert.ok(varWeight);
    assert.equal(formatUnitBadge(varWeight, "100g"), `1,10–1,25${NB}$/100g`);
    assert.equal(formatUnitBadge(varWeight, "lb"), `4,99–5,66${NB}$/lb`);
    assert.match(formatSecondaryUnitBadge(varWeight, "lb") ?? "", /^format variable/);

    // Compatibilité avec un ancien objet mis en cache sans perLbLow/per100gLow
    const legacyRange: NormalizedUnitInfo = {
      ...varWeight,
      per100gLow: undefined,
      perLbLow: undefined,
    };
    assert.equal(formatUnitBadge(legacyRange, "100g"), `1,10–1,25${NB}$/100g`);
    assert.equal(formatUnitBadge(legacyRange, "lb"), `4,99–5,66${NB}$/lb`);
  });

  it("ne modifie jamais les liquides ($/100ml), les comptes ($/u.) ni « Prix à vérifier »", () => {
    const milk = parseNormalizedUnit(4.49, "Lait Natrel 2 L");
    assert.equal(formatUnitBadge(milk, "100g"), `0,22${NB}$/100ml`);
    assert.equal(formatUnitBadge(milk, "lb"), `0,22${NB}$/100ml`);

    const eggs = parseNormalizedUnit(3.49, "Œufs gros 12 un.");
    assert.equal(formatUnitBadge(eggs, "100g"), `0,29${NB}$/u.`);
    assert.equal(formatUnitBadge(eggs, "lb"), `0,29${NB}$/u.`);

    const suspect: NormalizedUnitInfo = {
      quantity: 12240,
      rawUnit: "g",
      per100g: null,
      perLb: null,
      per100ml: null,
      perUnit: null,
      displayBadge: "Prix à vérifier",
      secondaryBadge: null,
      needsCheck: true,
    };
    assert.equal(formatUnitBadge(suspect, "100g"), "Prix à vérifier");
    assert.equal(formatUnitBadge(suspect, "lb"), "Prix à vérifier");
    assert.equal(formatSecondaryUnitBadge(suspect, "lb"), null);
    assert.equal(formatUnitBadge(null, "100g"), null);
  });

  it("calcule weightMetricValue même si un seul des champs per100g / perLb est rempli", () => {
    const lbOnly: NormalizedUnitInfo = {
      quantity: 1,
      rawUnit: "lb",
      per100g: null,
      perLb: 1.88,
      per100ml: null,
      perUnit: null,
      displayBadge: `1,88${NB}$/lb`,
      secondaryBadge: null,
      pricedPer: "lb",
    };
    assert.equal(weightMetricValue(lbOnly, "100g"), 0.41);
    assert.equal(weightMetricValue(lbOnly, "lb"), 1.88);
    assert.equal(formatUnitBadge(lbOnly, "100g"), `0,41${NB}$/100g`);

    const gOnly: NormalizedUnitInfo = {
      quantity: 1360,
      rawUnit: "g",
      per100g: 0.21,
      perLb: null,
      per100ml: null,
      perUnit: null,
      displayBadge: `0,21${NB}$/100g`,
      secondaryBadge: null,
    };
    assert.equal(weightMetricValue(gOnly, "lb"), 0.95);
    assert.equal(formatUnitBadge(gOnly, "lb"), `0,95${NB}$/lb`);
  });
});

describe("Jauge « Position du prix » — listedComparableRange (reproduction exacte du bogue)", () => {
  it("oranges navel (capture) : Super C 2,88 $ (1,36 kg = 0,21 $/100g) est TOUT À GAUCHE DANS LE VERT (4 %), jamais au milieu", () => {
    const r100 = listedComparableRange(ORANGES_ALL, {
      weightUnit: "100g",
      currentOffer: ORANGES_SUPER_C,
    });
    assert.equal(r100.mode, "unit");
    assert.equal(r100.dimension, "g");
    assert.equal(r100.count, 4);
    assert.equal(r100.totalPriced, 4);
    assert.equal(r100.unitSuffix, "/100g");
    assert.equal(r100.basisLabel, "au 100 g");
    assert.equal(r100.minValue, 0.21);
    assert.equal(r100.medianValue, 0.35);
    assert.equal(r100.maxValue, 0.44);
    assert.equal(r100.currentValue, 0.21);
    assert.equal(r100.gaugePct, 4);

    // Même chose en mode $/lb
    const rLb = listedComparableRange(ORANGES_ALL, {
      weightUnit: "lb",
      currentOffer: ORANGES_SUPER_C,
    });
    assert.equal(rLb.mode, "unit");
    assert.equal(rLb.unitSuffix, "/lb");
    assert.equal(rLb.basisLabel, "à la livre");
    assert.equal(rLb.minValue, 0.96);
    assert.equal(rLb.medianValue, 1.61);
    assert.equal(rLb.maxValue, 1.98);
    assert.equal(rLb.currentValue, 0.96);
    assert.equal(rLb.gaugePct, 4);
  });

  it("oranges navel : si l'offre mise en avant est Provigo (1,88 $/lb = 0,41 $/100g), la jauge la place dans le ROUGE (87 %), pas au vert", () => {
    const r = listedComparableRange(ORANGES_ALL, {
      weightUnit: "100g",
      currentOffer: ORANGES_PROVIGO,
    });
    assert.equal(r.currentValue, 0.41);
    assert.ok((r.gaugePct ?? 0) >= 80, `Attendu >= 80 % (rouge), obtenu ${r.gaugePct}`);
  });

  it("filtre « Au poids (/lb) » sur oranges navel : suit l'unité choisie ($/100g ou $/lb) et positionne Provigo au vert (4 %)", () => {
    const weightOnly = [ORANGES_PROVIGO, ORANGES_BTRUST];
    const r100 = listedComparableRange(weightOnly, {
      weightUnit: "100g",
      currentOffer: ORANGES_PROVIGO,
    });
    assert.equal(r100.mode, "unit");
    assert.equal(r100.unitSuffix, "/100g");
    assert.equal(r100.minValue, 0.41);
    assert.equal(r100.maxValue, 0.44);
    assert.equal(r100.gaugePct, 4);

    const rLb = listedComparableRange(weightOnly, {
      weightUnit: "lb",
      currentOffer: ORANGES_PROVIGO,
    });
    assert.equal(rLb.mode, "unit");
    assert.equal(rLb.unitSuffix, "/lb");
    assert.equal(rLb.minValue, 1.88);
    assert.equal(rLb.medianValue, 1.93);
    assert.equal(rLb.maxValue, 1.98);
    assert.equal(rLb.gaugePct, 4);
  });

  it("beurre formats mélangés (454 g à 4,44 $ et 5,99 $ vs 125 g à 3,49 $) : 4,44 $ est au vert (4 %), pas derrière le 125 g", () => {
    const b1 = makeItem(10, "Super C", "Beurre Sélection 454 g", 4.44);
    const b2 = makeItem(11, "Metro", "Beurre Lactantia 454 g", 5.99);
    const bSmall = makeItem(12, "IGA", "Beurre Lactantia 125 g", 3.49);
    const r = listedComparableRange([b1, b2, bSmall], {
      weightUnit: "100g",
      currentOffer: b1,
    });
    assert.equal(r.mode, "unit");
    assert.equal(r.minValue, 0.98);
    assert.equal(r.medianValue, 1.32);
    assert.equal(r.maxValue, 2.79);
    assert.equal(r.gaugePct, 4);
  });

  it("Red Bull multipacks (250 ml à 2,49 $, 4×250 ml à 7,49 $, 12×250 ml à 19,99 $) : le 12-pack (0,67 $/100ml) est au VERT (4 %), jamais au rouge", () => {
    const s1 = makeItem(20, "Pharmaprix", "Red Bull 250 ml", 2.49);
    const s4 = makeItem(21, "Maxi", "Red Bull 4 x 250 ml", 7.49);
    const s12 = makeItem(22, "Super C", "Red Bull 12 x 250 ml", 19.99);
    const r = listedComparableRange([s12, s4, s1], {
      weightUnit: "100g",
      currentOffer: s12,
    });
    assert.equal(r.mode, "unit");
    assert.equal(r.dimension, "ml");
    assert.equal(r.unitSuffix, "/100ml");
    assert.equal(r.minValue, 0.67);
    assert.equal(r.medianValue, 0.75);
    assert.equal(r.maxValue, 1.0);
    assert.equal(r.gaugePct, 4);
  });

  it("même format exact partout (3 beurres 454 g) : reste au prix affiché (4,44 $ à 5,99 $) et au vert", () => {
    const b1 = makeItem(30, "Super C", "Beurre 454 g", 4.44);
    const b2 = makeItem(31, "Maxi", "Beurre 454 g", 4.99);
    const b3 = makeItem(32, "IGA", "Beurre 454 g", 5.99);
    const r = listedComparableRange([b1, b2, b3], {
      weightUnit: "100g",
      currentOffer: b1,
    });
    assert.equal(r.mode, "price");
    assert.equal(r.unitSuffix, "");
    assert.equal(r.minValue, 4.44);
    assert.equal(r.medianValue, 4.99);
    assert.equal(r.maxValue, 5.99);
    assert.equal(r.gaugePct, 4);
  });

  it("offres sans format ni poids : utilise le prix affiché et ignore les rabais seuls / prix nuls", () => {
    const a = makeItem(40, "Maxi", "Bleuets frais", 1.97);
    const b = makeItem(41, "IGA", "Bleuets frais", 3.99);
    const rebate = makeItem(42, "Costco", "Bleuets", null, { isRebateOnly: true });
    const r = listedComparableRange([a, b, rebate], {
      weightUnit: "100g",
      currentOffer: a,
    });
    assert.equal(r.mode, "price");
    assert.equal(r.count, 2);
    assert.equal(r.totalPriced, 2);
    assert.equal(r.minValue, 1.97);
    assert.equal(r.maxValue, 3.99);
    assert.equal(r.gaugePct, 4);
  });

  it("mélange offres avec poids + 1 offre sans format : exclut l'offre sans format de l'échelle unitaire", () => {
    const noSize = makeItem(50, "Marché", "Oranges navel", 2.99);
    const r = listedComparableRange([...ORANGES_ALL, noSize], {
      weightUnit: "100g",
      currentOffer: ORANGES_SUPER_C,
    });
    assert.equal(r.mode, "unit");
    assert.equal(r.count, 4);
    assert.equal(r.totalPriced, 5);
    assert.equal(r.minValue, 0.21);
    assert.equal(r.maxValue, 0.44);
    assert.equal(r.gaugePct, 4);
  });

  it("si l'offre courante n'a pas de format, ne compare jamais un prix brut sur une échelle $/100g", () => {
    const noSize = makeItem(51, "Marché", "Oranges navel", 2.99);
    const r = listedComparableRange([...ORANGES_ALL, noSize], {
      weightUnit: "100g",
      currentOffer: noSize,
    });
    assert.equal(r.mode, "price");
    assert.equal(r.currentValue, 2.99);
  });

  it("une seule offre ou offres au même prix unitaire : gaugePct est null (repli sur le signal)", () => {
    const r1 = listedComparableRange([ORANGES_SUPER_C], {
      weightUnit: "100g",
      currentOffer: ORANGES_SUPER_C,
    });
    assert.equal(r1.gaugePct, null);
    assert.equal(r1.count, 1);

    const samePrice = makeItem(60, "Maxi", "Oranges navel", 2.88, { description: "1,36 kg" });
    const r2 = listedComparableRange([ORANGES_SUPER_C, samePrice], {
      weightUnit: "100g",
      currentOffer: ORANGES_SUPER_C,
    });
    assert.equal(r2.gaugePct, null);
  });
});

describe("Préférence globale weightUnit & cohérence transversale (Comparer, Aperçu, Fiche)", () => {
  it("DEFAULT_APPEARANCE.weightUnit vaut « 100g » et normalizeAppearance valide « lb » et rejette l'invalide", () => {
    assert.equal(DEFAULT_APPEARANCE.weightUnit, "100g");
    assert.equal(normalizeAppearance({ weightUnit: "lb" }).weightUnit, "lb");
    assert.equal(normalizeAppearance({ weightUnit: "100g" }).weightUnit, "100g");
    assert.equal(
      normalizeAppearance({ weightUnit: "oz" as never }).weightUnit,
      "100g"
    );
  });

  it("compare-sort adapte ses libellés d'en-tête et son Meilleur prix selon weightUnit", () => {
    assert.equal(unitSortGroupLabel(0, "100g"), "Au poids ($/100 g)");
    assert.equal(unitSortGroupLabel(0, "lb"), "Au poids ($/lb)");

    const best100 = cheapestOfferSummary(ORANGES_ALL, "100g");
    assert.equal(best100?.item.id, ORANGES_SUPER_C.id);
    assert.equal(best100?.unitLabel, `0,21${NB}$/100 g`);

    const bestLb = cheapestOfferSummary(ORANGES_ALL, "lb");
    assert.equal(bestLb?.item.id, ORANGES_SUPER_C.id);
    assert.equal(bestLb?.unitLabel, `0,96${NB}$/lb`);

    // Un article vendu /lb montre son équivalent $/100 g quand le filtre est en $/100g, mais pas en double quand le filtre est en $/lb
    assert.equal(cheapestOfferSummary([ORANGES_PROVIGO], "100g")?.unitLabel, `0,41${NB}$/100 g`);
    assert.equal(cheapestOfferSummary([ORANGES_PROVIGO], "lb")?.unitLabel, null);
  });

  it("offer-navigation et cheaperElsewhereSentence respectent weightUnit", () => {
    const cmp100 = compareOfferToReference(
      offerPeekFromFlyerItem(ORANGES_SUPER_C),
      offerPeekFromFlyerItem(ORANGES_PROVIGO),
      "100g"
    );
    assert.equal(cmp100.verdict, "cheaper");
    assert.match(cmp100.label, /au 100 g/);

    const cmpLb = compareOfferToReference(
      offerPeekFromFlyerItem(ORANGES_SUPER_C),
      offerPeekFromFlyerItem(ORANGES_PROVIGO),
      "lb"
    );
    assert.equal(cmpLb.verdict, "cheaper");
    assert.match(cmpLb.label, /à la livre/);

    const sentenceLb = cheaperElsewhereSentence(
      { merchant: ORANGES_PROVIGO.merchant, price: ORANGES_PROVIGO.price, unitInfo: ORANGES_PROVIGO.unitInfo },
      {
        offer: {
          id: ORANGES_SUPER_C.id,
          flyerId: ORANGES_SUPER_C.flyerId,
          merchant: ORANGES_SUPER_C.merchant,
          price: ORANGES_SUPER_C.price,
          priceDisplay: ORANGES_SUPER_C.priceDisplay,
          unitInfo: ORANGES_SUPER_C.unitInfo,
        },
        basis: "unit",
      },
      "lb"
    );
    assert.match(sentenceLb, /0,96\u00A0\$\/lb/);
    assert.match(sentenceLb, /1,88\u00A0\$\/lb/);
  });

  it("convertWeightBadgeText convertit les badges déjà enregistrés (Ma liste, Imbattable) sans toucher aux liquides ni aux unités", () => {
    assert.equal(convertWeightBadgeText(`1,88${NB}$/lb`, "100g"), `0,41${NB}$/100g`);
    assert.equal(convertWeightBadgeText(`1,88${NB}$/lb`, "lb"), `1,88${NB}$/lb`);
    assert.equal(convertWeightBadgeText(`0,21${NB}$/100g`, "lb"), `0,95${NB}$/lb`);
    assert.equal(convertWeightBadgeText(`~0,41${NB}$/100g`, "lb"), `~1,86${NB}$/lb`);
    assert.equal(convertWeightBadgeText(`1,10–1,25${NB}$/100g`, "lb"), `4,99–5,67${NB}$/lb`);
    assert.equal(convertWeightBadgeText(`0,22${NB}$/100ml`, "lb"), `0,22${NB}$/100ml`);
    assert.equal(convertWeightBadgeText(`0,29${NB}$/u.`, "lb"), `0,29${NB}$/u.`);
    assert.equal(convertWeightBadgeText(null, "lb"), null);
    assert.equal(convertWeightBadgeText("", "100g"), null);
  });

  it("gère un mélange /kg, /100g (charcuterie) et /lb sur la même jauge normalisée", () => {
    const kgItem = makeItem(70, "IGA", "Poitrines de poulet", 9.9, { postPriceText: "/kg" });
    const deliItem = makeItem(71, "Metro", "Poitrines de poulet", 1.49, { postPriceText: "/100g" });
    const lbItem = makeItem(72, "Maxi", "Poitrines de poulet", 5.99, { postPriceText: "/lb" });
    // 0,99 $/100g (IGA) < 1,32 $/100g (Maxi 5,99 $/lb) < 1,49 $/100g (Metro)
    const r100 = listedComparableRange([kgItem, deliItem, lbItem], {
      weightUnit: "100g",
      currentOffer: kgItem,
    });
    assert.equal(r100.mode, "unit");
    assert.equal(r100.minValue, 0.99);
    assert.equal(r100.maxValue, 1.49);
    assert.equal(r100.gaugePct, 4);

    assert.equal(formatUnitBadge(kgItem.unitInfo, "100g"), `0,99${NB}$/100g`);
    assert.equal(formatUnitBadge(lbItem.unitInfo, "100g"), `1,32${NB}$/100g`);
    assert.equal(formatUnitBadge(deliItem.unitInfo, "100g"), `1,49${NB}$/100g`);
    assert.equal(formatUnitBadge(kgItem.unitInfo, "lb"), `4,49${NB}$/lb`);
    assert.equal(formatUnitBadge(lbItem.unitInfo, "lb"), `5,99${NB}$/lb`);
    assert.equal(formatUnitBadge(deliItem.unitInfo, "lb"), `6,76${NB}$/lb`);
  });

  it("cas limites de relecture : 3 pots identiques 1 kg, offre unique /lb, réduflation 400 g vs 454 g et sans format + /lb", () => {
    // 1. 3 pots identiques de 1 kg → reste au prix affiché (pas de faux positif isSoldByWeightUnit)
    const pb1 = makeItem(80, "Maxi", "Beurre d'arachide Kraft 1 kg", 5.99);
    const pb2 = makeItem(81, "Super C", "Beurre d'arachide Kraft 1 kg", 6.49);
    const pb3 = makeItem(82, "Metro", "Beurre d'arachide Kraft 1 kg", 7.99);
    const rPb = listedComparableRange([pb1, pb2, pb3], { weightUnit: "100g", currentOffer: pb1 });
    assert.equal(rPb.mode, "price");
    assert.equal(rPb.unitSuffix, "");
    assert.equal(rPb.minValue, 5.99);
    assert.equal(rPb.maxValue, 7.99);
    assert.equal(rPb.gaugePct, 4);

    // 2. Une seule offre vendue /lb garde son unité normalisée ($/100g ou $/lb)
    const singleLb100 = listedComparableRange([ORANGES_PROVIGO], {
      weightUnit: "100g",
      currentOffer: ORANGES_PROVIGO,
    });
    assert.equal(singleLb100.mode, "unit");
    assert.equal(singleLb100.unitSuffix, "/100g");
    assert.equal(singleLb100.minValue, 0.41);
    assert.equal(singleLb100.gaugePct, null);

    const singleLb = listedComparableRange([ORANGES_PROVIGO], {
      weightUnit: "lb",
      currentOffer: ORANGES_PROVIGO,
    });
    assert.equal(singleLb.mode, "unit");
    assert.equal(singleLb.unitSuffix, "/lb");
    assert.equal(singleLb.minValue, 1.88);
    assert.equal(singleLb.gaugePct, null);

    // 3. Réduflation 400 g (4,99 $ = 1,25 $/100g) vs 454 g (5,29 $ = 1,17 $/100g) : le 454 g #1 est au VERT (4 %) !
    const ch454 = makeItem(83, "Maxi", "Fromage cheddar 454 g", 5.29);
    const ch400 = makeItem(84, "IGA", "Fromage cheddar 400 g", 4.99);
    const rShrink = listedComparableRange([ch454, ch400], {
      weightUnit: "100g",
      currentOffer: ch454,
    });
    assert.equal(rShrink.mode, "unit");
    assert.equal(rShrink.minValue, 1.17);
    assert.equal(rShrink.maxValue, 1.25);
    assert.equal(rShrink.gaugePct, 4);

    // 4. Offre courante sans format face à des offres /lb : ne JAMAIS polluer Bas avec 1,88 $/lb !
    const unsized = makeItem(85, "Marché", "Oranges navel", 2.99);
    const rUnsized = listedComparableRange([unsized, ORANGES_SUPER_C, ORANGES_PROVIGO, ORANGES_BTRUST], {
      weightUnit: "100g",
      currentOffer: unsized,
    });
    assert.equal(rUnsized.mode, "price");
    assert.equal(rUnsized.minValue, 2.88);
    assert.equal(rUnsized.maxValue, 2.99);
  });

  it("verdict summaryForShownOffers et adaptWeightTextInSentence ne mélangent jamais $/100g et $/lb ; liquides jamais en %/lb", () => {
    // Verdict serveur mixte (0,21 $/100g contre 1,88 $/lb) unifié selon weightUnit
    const serverMixed = `Meilleur prix au format ailleurs cette semaine : 2,88${NB}$ (0,21${NB}$/100g) chez Super C contre 1,88${NB}$/lb ici.`;
    const shown = [
      {
        id: ORANGES_SUPER_C.id,
        flyerId: ORANGES_SUPER_C.flyerId,
        merchant: ORANGES_SUPER_C.merchant,
        price: ORANGES_SUPER_C.price,
        priceDisplay: ORANGES_SUPER_C.priceDisplay,
        unitInfo: ORANGES_SUPER_C.unitInfo,
        formatDiffers: true,
      },
    ];
    const refProvigo = {
      merchant: ORANGES_PROVIGO.merchant,
      price: ORANGES_PROVIGO.price,
      unitInfo: ORANGES_PROVIGO.unitInfo,
    };
    const unified100 = summaryForShownOffers(
      serverMixed,
      { id: ORANGES_SUPER_C.id, flyerId: ORANGES_SUPER_C.flyerId },
      refProvigo,
      shown,
      "100g"
    );
    assert.match(unified100, /0,21\u00A0\$\/100g/);
    assert.match(unified100, /0,41\u00A0\$\/100g/);
    assert.doesNotMatch(unified100, /\$\/lb/);

    const unifiedLb = summaryForShownOffers(
      serverMixed,
      { id: ORANGES_SUPER_C.id, flyerId: ORANGES_SUPER_C.flyerId },
      refProvigo,
      shown,
      "lb"
    );
    assert.match(unifiedLb, /0,96\u00A0\$\/lb/);
    assert.match(unifiedLb, /1,88\u00A0\$\/lb/);
    assert.doesNotMatch(unifiedLb, /\$\/100g/);

    // adaptWeightTextInSentence sur raison Aubaines & note Planificateur
    assert.equal(
      adaptWeightTextInSentence("Spécial de couverture (1,88 $/lb)", "100g"),
      `Spécial de couverture (0,41${NB}$/100g)`
    );
    assert.equal(
      adaptWeightTextInSentence("Excellent prix unitaire (0,21 $/100g)", "lb"),
      `Excellent prix unitaire (0,95${NB}$/lb)`
    );
    assert.equal(
      adaptWeightTextInSentence("Compare les formats au 100 g et au 100 ml", "lb"),
      "Compare les formats à la livre et au 100 ml"
    );

    // Liquides en mode $/lb : dim === "ml" (jamais "g", donc jamais %/lb)
    const milk1 = makeItem(90, "Maxi", "Lait Natrel 2 L", 4.49);
    const milk2 = makeItem(91, "Metro", "Lait Natrel 1 L", 2.99);
    const cmpMilk = compareOfferToReference(
      offerPeekFromFlyerItem(milk1),
      offerPeekFromFlyerItem(milk2),
      "lb"
    );
    assert.equal(cmpMilk.basis, "unit");
    assert.equal(cmpMilk.dim, "ml");
    assert.match(cmpMilk.label, /au 100 ml/);
    assert.doesNotMatch(cmpMilk.label, /livre|lb/i);
  });

  it("tous les écrans principaux branchent weightUnit et aucun composant n'affiche unitInfo.displayBadge en brut", () => {
    const files = [
      "AppShell.tsx",
      "FavoritesView.tsx",
      "CompareView.tsx",
      "PromosView.tsx",
      "ProductModal.tsx",
      "OfferQuickLook.tsx",
      "FlyerInspectorPanel.tsx",
      "FlyerViewer.tsx",
      "RecordsStrip.tsx",
      "TopDealsStrip.tsx",
      "PlannerView.tsx",
      "BarcodeScannerModal.tsx",
      "ShoppingListView.tsx",
      "PriceMatchSheet.tsx",
      "SettingsModal.tsx",
    ];
    for (const f of files) {
      const src = readFileSync(path.join(process.cwd(), "src", "components", f), "utf8");
      assert.match(src, /weightUnit/, `${f} doit prendre en compte weightUnit`);
    }

    const componentsDir = path.join(process.cwd(), "src", "components");
    for (const f of readdirSync(componentsDir).filter((n) => n.endsWith(".tsx"))) {
      const src = readFileSync(path.join(componentsDir, f), "utf8");
      assert.doesNotMatch(
        src,
        /\.displayBadge\b/,
        `${f} ne doit pas afficher unitInfo.displayBadge brut : utiliser formatUnitBadge(unitInfo, weightUnit)`
      );
    }
  });
});
