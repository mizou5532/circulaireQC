import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseAlertInput, selectAlertMatches } from "../alert-matching";
import {
  addToListLabel,
  isPriceMatchEligible,
  isUnpricedItem,
  priceMatchUnavailableReason,
} from "../item-actions";
import { classifyAisle, formatPriceDisplay, formatSavings, parseNormalizedUnit } from "../pricing";
import type { FlyerItem } from "../types";

let nextId = 1;
function item(o: Partial<FlyerItem> & { name: string }): FlyerItem {
  const price = o.price !== undefined ? o.price : 4.99;
  return {
    id: o.id ?? nextId++,
    flyerId: 1,
    merchant: o.merchant ?? "IGA",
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
    unitInfo: price === null ? null : parseNormalizedUnit(price, o.name, o.description, o.postPriceText),
    aisle: classifyAisle(o.name, o.description),
    dietaryTags: [],
    isRebateOnly: o.isRebateOnly,
  } as unknown as FlyerItem;
}

describe("V3.5 Lot 4 — [P1-10] Articles sans prix & Imbattable", () => {
  it("sans prix → + Rappel, jamais Imbattable", () => {
    const unpriced = item({ name: "Jambon Toupie", price: null });
    assert.equal(isUnpricedItem(unpriced), true);
    assert.equal(isPriceMatchEligible(unpriced, "Maxi"), false);
    assert.equal(addToListLabel(unpriced, false), "+ Rappel");
    assert.equal(priceMatchUnavailableReason(unpriced, "Maxi"), "Prix requis pour une preuve Imbattable");
  });

  it("rabais par paquet Costco (isRebateOnly) → pas d'Imbattable", () => {
    assert.equal(isPriceMatchEligible(item({ name: "Poulet", price: 5, merchant: "Costco", isRebateOnly: true }), "Maxi"), false);
  });

  it("[P1-15] article déjà chez Maxi → aucune preuve « Circulaire concurrent : Maxi »", () => {
    const maxi = item({ name: "Beurre Lactantia", price: 4.97, merchant: "Maxi" });
    assert.equal(isPriceMatchEligible(maxi, "Maxi"), false);
    assert.match(priceMatchUnavailableReason(maxi, "Maxi") ?? "", /Déjà en spécial chez Maxi/);
    assert.equal(isPriceMatchEligible(item({ name: "Beurre", price: 4.77, merchant: "IGA" }), "Maxi"), true);
  });

  it("bannières canoniques : Shoppers Drug Mart = Pharmaprix", () => {
    assert.equal(isPriceMatchEligible(item({ name: "X", price: 2, merchant: "Shoppers Drug Mart" }), "Pharmaprix"), false);
  });
});

describe("V3.5 Lot 4 — [P1-11] Signe d'économies", () => {
  it("toujours positif avec « + »", () => {
    assert.match(formatSavings(4.02), /^\+4,02.\$$/);
    assert.match(formatSavings(-4.02), /^\+4,02.\$$/);
    assert.match(formatSavings(0), /^0,00.\$$/);
    assert.equal(formatSavings(null), "—");
  });
});

describe("V3.5 Lot 4 — [P1-12] Alertes de prix pertinentes", () => {
  it("libellé personnel nettoyé + prix cible détecté", () => {
    const p = parseAlertInput("Beurre test QA ≤ 4,99\u00A0$");
    assert.equal(p.query, "beurre");
    assert.equal(p.targetPrice, 4.99);
    assert.equal(p.label, "Beurre test QA");
  });

  it("prix cible explicite prioritaire", () => {
    assert.equal(parseAlertInput("Poulet halal", "5.49").targetPrice, 5.49);
    assert.equal(parseAlertInput("Poulet halal").query, "poulet halal");
  });

  it("« Beurre ≤ 4,99\u00A0$ » ne matche plus le beurre à l'ail 125 g ni le lait de beurre", () => {
    const matches = selectAlertMatches(
      [
        item({ name: "Beurre à l'ail Lactantia 125 g", price: 2.49 }),
        item({ name: "Neilson lait de beurre 1 L", price: 2.29 }),
        item({ name: "REVLON beurre Super Lustrous", price: 8.99, merchant: "Pharmaprix" }),
        item({ name: "Beurre Compliments 454 g", price: 4.77 }),
        item({ name: "Beurre Lactantia 454 g", price: 5.49 }),
        item({ name: "Beurre Natrel", price: null }),
      ],
      "beurre"
    );
    assert.deepEqual(
      matches.map((m) => m.name),
      ["Beurre Compliments 454 g", "Beurre Lactantia 454 g"]
    );
  });

  it("requête sans intention connue → mots-clés + garde non alimentaire", () => {
    const matches = selectAlertMatches(
      [item({ name: "Riz basmati Tilda 2 kg", price: 9.99 }), item({ name: "Pâtes Barilla", price: 1.99 })],
      "riz basmati"
    );
    assert.deepEqual(matches.map((m) => m.name), ["Riz basmati Tilda 2 kg"]);
  });
});
