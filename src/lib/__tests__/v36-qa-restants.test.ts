import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estimatePromoCycleWeeks } from "../analytics";
import { cheapestOfferSummary, sortCompareItems, unitSortKey } from "../compare-sort";
import {
  buildFlyerOptions,
  collapsePriceVariants,
  describeFlyerRefresh,
  priceVariantsLabel,
} from "../dedupe";
import { fixRetailerTypos } from "../flyer-title";
import { parseNormalizedUnit } from "../pricing";
import { listCounterTitle } from "../shopping-helpers";
import { sortSnapshotDealCandidates } from "../storage";
import type { FlyerItem, FlyerSummary, NormalizedUnitInfo } from "../types";

function item(partial: Partial<FlyerItem> & Pick<FlyerItem, "id" | "name" | "price">): FlyerItem {
  return {
    flyerId: 1,
    merchant: "Maxi",
    brand: null,
    description: null,
    saleStory: null,
    originalPrice: null,
    priceDisplay: partial.price === null ? "Voir en magasin" : `${partial.price.toFixed(2).replace(".", ",")} $`,
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Autres",
    normalizedKey: partial.name.toLowerCase(),
    unitInfo: null,
    discountPercent: null,
    ...partial,
  };
}

function unit(quantity: number, rawUnit: string, extra: Partial<NormalizedUnitInfo> = {}): NormalizedUnitInfo {
  return {
    quantity,
    rawUnit,
    per100g: null,
    perLb: null,
    per100ml: null,
    perUnit: null,
    displayBadge: null,
    secondaryBadge: null,
    ...extra,
  };
}

function flyer(id: number, merchant: string, name: string): FlyerSummary {
  return {
    id,
    merchant,
    merchantId: id,
    merchantLogo: null,
    name,
    validFrom: "2026-11-27T05:00:00Z",
    validTo: "2026-12-03T05:00:00Z",
    availableFrom: "2026-11-26T05:00:00Z",
    categories: [],
    thumbnailUrl: null,
    path: null,
    width: 0,
    height: 0,
    resolutions: [],
    postalCode: "H2X1Y4",
    status: "active",
    isMajorQuebecGrocery: true,
  };
}

describe("V3.6 — QA 1 : compteurs cohérents", () => {
  it("libellé unique « restants sur total » pour toutes les pastilles de liste", () => {
    assert.equal(listCounterTitle("QA Test", 3, 12), "« QA Test » : 3 articles à acheter sur 12");
    assert.equal(listCounterTitle("Ma liste principale", 1, 1), "« Ma liste principale » : 1 article à acheter sur 1");
  });

  it("« Actualiser » explique pourquoi « Nouveaux (9) » devient « (8) »", () => {
    const before = [
      { ...flyer(1, "Maxi", "Circulaire"), status: "preview" as const },
      flyer(2, "IGA", "Circulaire"),
    ];
    const after = [{ ...flyer(1, "Maxi", "Circulaire"), status: "active" as const }];
    const msg = describeFlyerRefresh(before, after);
    assert.match(msg, /1 expiré retiré/);
    assert.match(msg, /1 avant-première maintenant en vigueur/);
    assert.match(describeFlyerRefresh(after, after), /aucun changement/);
  });
});

describe("V3.6 — QA 2 : fiche & comparateur honnêtes", () => {
  it("« Meilleur prix » d'une recherche au poids garde son unité (2,63 $/lb, jamais « 2,63 $ »)", () => {
    const items = [
      item({ id: 1, name: "Beurre A", price: 2.63, priceDisplay: "2,63 $/lb", unitInfo: unit(1, "lb", { perLb: 2.63, per100g: 0.58 }) }),
      item({ id: 2, name: "Beurre B", price: 5.99, unitInfo: unit(454, "g", { per100g: 1.32, perLb: 5.99 }) }),
      item({ id: 3, name: "Beurre C", price: 4.97, unitInfo: unit(454, "g", { per100g: 1.09, perLb: 4.97 }) }),
    ];
    const best = cheapestOfferSummary(items);
    assert.ok(best);
    // Audit déc. 2026 (§6.2) : tout se compare au 100 g ; « Beurre A » 0,58 $/100 g est le meilleur
    // prix (avant : le format majoritaire gagnait, au prix total — ce que le rapport rejette).
    // L'intention de V3.6 reste : son prix est montré avec son unité, jamais « 2,63 $ ».
    assert.equal(best.item.id, 1);
    assert.equal(best.soldByWeight, true);
    assert.equal(best.label, items[0].priceDisplay); // « 2,63 $/lb »
    const weightOnly = cheapestOfferSummary([items[0]]);
    assert.equal(weightOnly?.label, "2,63 $/lb");
  });

  it("Ritz 162–212 g : fourchette réelle, plus de point milieu inventé (187 g)", () => {
    const u = parseNormalizedUnit(3.49, "Craquelins Ritz", "162-212 g");
    assert.ok(u);
    assert.equal(u.quantity, 162);
    assert.equal(u.isEstimated, true);
    assert.match(u.displayBadge ?? "", /^1,65–2,15 \$\/100g$/);
  });

  it("cycle promo mesuré en vraies semaines (relevés espacés ≠ cycle de 1 semaine)", () => {
    const rows = [
      { week: "2026-W30", price: 3.99 },
      { week: "2026-W31", price: 5.49 },
      { week: "2026-W32", price: 5.49 },
      { week: "2026-W36", price: 3.99 },
      { week: "2026-W37", price: 5.49 },
    ];
    assert.equal(estimatePromoCycleWeeks(rows), 6);
    assert.equal(estimatePromoCycleWeeks(rows.slice(0, 2)), null); // 2 relevés : aucun cycle annoncé
  });
});

describe("V3.6 — QA 3 : variantes de prix d'un même article", () => {
  it("Bavette Houston 7,99 $ et 5,47 $ → 1 carte à 5,47 $ « aussi 7,99 $ »", () => {
    const out = collapsePriceVariants([
      item({ id: 10, name: "Bavette de bœuf Houston", price: 7.99 }),
      item({ id: 11, name: "BAVETTE DE BŒUF HOUSTON", price: 5.47 }),
      item({ id: 12, name: "Pain La Récolte", price: 2.99 }),
    ]);
    assert.equal(out.length, 2);
    const bavette = out.find((i) => i.id === 11);
    assert.ok(bavette);
    assert.deepEqual(bavette.priceVariants?.map((v) => v.price), [7.99]);
    assert.match(priceVariantsLabel(bavette.priceVariants) ?? "", /^Aussi 7,99 \$ dans ce circulaire/);
  });

  it("Mini-concombres 1,99 $ / 0,50 $ au même format : prix unitaire inventé (0,08 $/u) retiré", () => {
    const sac = unit(6, "unité", { perUnit: 0.33, displayBadge: "0,33 $/u." });
    const out = collapsePriceVariants([
      item({ id: 20, name: "Mini-concombres", price: 1.99, unitInfo: sac }),
      item({ id: 21, name: "Mini-concombres", price: 0.5, unitInfo: { ...sac, perUnit: 0.08, displayBadge: "0,08 $/u." } }),
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 21);
    assert.equal(out[0].unitInfo, null);
  });

  it("même nom dans deux bannières ou deux circulaires : jamais fusionné", () => {
    const out = collapsePriceVariants([
      item({ id: 30, name: "Beurre Gay Lea", price: 4.99, merchant: "Maxi" }),
      item({ id: 31, name: "Beurre Gay Lea", price: 5.49, merchant: "IGA" }),
      item({ id: 32, name: "Beurre Gay Lea", price: 5.29, merchant: "Maxi", flyerId: 2 }),
    ]);
    assert.equal(out.length, 3);
  });

  it("« Comparer 2 circulaires » : libellés toujours distincts, épiceries d'abord", () => {
    const opts = buildFlyerOptions([
      flyer(5, "Princess Auto", "Circulaire"),
      flyer(1, "Jean Coutu", "Circulaire de la semaine"),
      flyer(2, "Jean Coutu", "Circulaire de la semaine"),
      flyer(3, "Super C", "Circulaire"),
    ]);
    const labels = opts.map((o) => o.label);
    assert.equal(new Set(labels).size, labels.length);
    assert.equal(opts[opts.length - 1].flyer.merchant, "Princess Auto");
    assert.equal(opts[opts.length - 1].group, "Autres commerces");
    assert.ok(labels.some((l) => /circulaire n° 2$/.test(l)));
  });
});

describe("V3.6 — QA 4 : Vedettes classées par rabais réel, pas par prix le plus bas", () => {
  it("les candidats ne sont plus les articles les moins chers", () => {
    const rows = [
      { flyer_item_id: 1, price: 0.99, original_price: null, unit_badge: null, aisle: "Pharmacie & maison" },
      { flyer_item_id: 2, price: 7.99, original_price: 14.99, unit_badge: "1,76 $/100g", aisle: "Viandes & poissons" },
      { flyer_item_id: 3, price: 0.99, original_price: 1.29, unit_badge: null, aisle: "Fruits & légumes" },
    ];
    assert.deepEqual(sortSnapshotDealCandidates(rows).map((r) => r.flyer_item_id), [2, 3, 1]);
  });
});

describe("V3.6 — QA 6 : tri au 100 g des articles tarifés au $/lb", () => {
  it("Aurès 5,44 $/lb est classé au 100 g (1,20 $) et non relégué à la fin", () => {
    const aures = item({ id: 40, name: "Poulet Aurès", price: 5.44, unitInfo: unit(1, "lb", { perLb: 5.44 }) });
    const sans = item({ id: 41, name: "Poulet sans format", price: 9.99 });
    const cher = item({ id: 42, name: "Poulet cher", price: 12, unitInfo: unit(454, "g", { per100g: 2.64 }) });
    assert.equal(unitSortKey(aures.unitInfo).rank, 0);
    assert.ok(Math.abs(unitSortKey(aures.unitInfo).value - 1.1993) < 0.001);
    assert.deepEqual(sortCompareItems([sans, cher, aures], "unit").map((i) => i.id), [40, 42, 41]);
  });
});

describe("V3.6 — QA 9 : coquilles des détaillants", () => {
  it("corrige les fautes certaines en gardant la casse", () => {
    assert.equal(fixRetailerTypos("REVOLN rouge à lèvres"), "REVLON rouge à lèvres");
    assert.equal(fixRetailerTypos("PARNISH"), "PANAIS");
    assert.equal(fixRetailerTypos("PEINES DE SAVON Dove"), "PAINS DE SAVON Dove");
    assert.equal(fixRetailerTypos("ACCCESOIRES auto"), "ACCESSOIRES auto");
    assert.equal(fixRetailerTypos("ARTIFICAL TREES"), "ARTIFICIAL TREES");
    assert.equal(fixRetailerTypos("c'est encore mmmeilleur"), "c'est encore meilleur");
    assert.equal(fixRetailerTypos("BEURRE SALE"), "BEURRE SALÉ");
    assert.equal(fixRetailerTypos("Sante"), "Santé");
    assert.equal(fixRetailerTypos("BEURRE\nLACTANTIA"), "BEURRE LACTANTIA");
  });

  it("aucun faux positif sur l'anglais ou un texte correct", () => {
    assert.equal(fixRetailerTypos("Garage Sale"), "Garage Sale");
    assert.equal(fixRetailerTypos("Beurre Lactantia 454 g"), "Beurre Lactantia 454 g");
    assert.equal(fixRetailerTypos(null), null);
  });
});
