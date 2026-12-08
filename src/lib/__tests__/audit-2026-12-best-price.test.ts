/**
 * Audit déc. 2026 — §6.2 : « Meilleur prix » du Comparer au prix unitaire, en-tête = carte nº 1.
 *
 * Avant : l'en-tête prenait le prix TOTAL le plus bas de la famille majoritaire (beurre Lactantia
 * 250 g à 3,49 $ = 1,40 $/100 g devant le Sélection 454 g à 4,44 $ = 0,98 $/100 g) et le tri
 * « Prix croissant » mélangeait des $/lb et des prix à la pièce (souvlaki « 1,69 $/ch. » 2e d'une
 * recherche « poulet » classée en $/lb). Les exemples reprennent les vraies offres de la semaine.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cheapestOfferSummary,
  hasAmbiguousUnitPrice,
  primaryUnitRank,
  sortCompareItems,
  COMPARE_SORT_OPTIONS,
} from "../compare-sort";
import { formatPriceDisplay, parseNormalizedUnit } from "../pricing";
import type { FlyerItem } from "../types";

let nextId = 1;
function offer(
  merchant: string,
  name: string,
  price: number | null,
  extra: { post?: string | null; description?: string | null; priceDisplay?: string } = {}
): FlyerItem {
  const id = nextId++;
  return {
    id,
    flyerId: 1,
    merchant,
    name,
    brand: null,
    description: extra.description ?? null,
    saleStory: null,
    price,
    originalPrice: null,
    priceDisplay: extra.priceDisplay ?? formatPriceDisplay(price, null, extra.post ?? null),
    prePriceText: null,
    postPriceText: extra.post ?? null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Autres",
    normalizedKey: name.toLowerCase(),
    unitInfo: price === null ? null : parseNormalizedUnit(price, name, extra.description, extra.post),
    discountPercent: null,
  } as FlyerItem;
}

/** L'en-tête « Meilleur prix » doit toujours montrer la carte nº 1 du tri par défaut. */
function assertHeaderIsCardOne(items: FlyerItem[]) {
  const sorted = sortCompareItems(items, "price");
  const best = cheapestOfferSummary(items);
  assert.ok(best, "un meilleur prix est attendu");
  assert.equal(best.item.id, sorted[0].id, "en-tête ≠ carte nº 1");
  assert.ok(best.label.startsWith(sorted[0].priceDisplay), `en-tête « ${best.label} » ≠ prix de la carte « ${sorted[0].priceDisplay} »`);
  return { sorted, best };
}

describe("Audit §6.2 — « Meilleur prix » au prix unitaire, en-tête = carte nº 1", () => {
  it("beurre : le Sélection 454 g à 4,44 $ (0,98 $/100 g) passe devant Lactantia 250 g à 3,49 $ (1,40 $/100 g)", () => {
    const lactantia = offer("Marché Ami", "beurre Lactantia 250 g", 3.49);
    const metro = offer("Metro", "BEURRE SELECTION | SELECTION BUTTER 454 G", 4.44, {
      priceDisplay: "4,44 $ (membre) / 4,99 $",
    });
    const walmart = offer("Walmart", "Beurre Great Value 454 g", 4.97);
    const { sorted, best } = assertHeaderIsCardOne([lactantia, walmart, metro]);
    assert.deepEqual(sorted.map((i) => i.id), [metro.id, walmart.id, lactantia.id]);
    assert.equal(best.item.merchant, "Metro");
    // Le prix de la carte, puis son prix unitaire (preuve du classement)
    assert.equal(best.label, "4,44 $ (membre) / 4,99 $");
    assert.equal(best.unitLabel, "0,98 $/100 g");
  });

  it("lait : MarchesTAU à 0,42 $/100 ml passe devant IGA à 0,43 $/100 ml", () => {
    const iga = offer("IGA", "LAIT LACTANTIA ULTRA PUR 1,5 L", 6.49);
    const tau = offer("MarchesTAU", "LAIT BIOLOGIQUE NUTRINOR 2 L", 8.49);
    const { best } = assertHeaderIsCardOne([iga, tau]);
    assert.equal(best.item.id, tau.id);
    assert.equal(best.unitLabel, "0,42 $/100 ml");
  });

  it("Red Bull : l'offre au choix « Monster 473 mL ou Red Bull 355 mL » n'est jamais nº 1 ; Walmart à 0,85 $/100 ml l'est", () => {
    const choix = offer("Pharmaprix", "MONSTER (473 mL) ou RED BULL (355 mL) Boisson énergisante", 3.0);
    const walmart = offer("Walmart", "Boisson énergisante Red Bull 8 x 250 ml", 16.97);
    const tradition = offer("Les Marchés Tradition", "BOISSON ÉNERGISANTE RED BULL 250 ml", 3.25);
    const { sorted, best } = assertHeaderIsCardOne([choix, tradition, walmart]);
    assert.equal(best.item.id, walmart.id);
    // Les offres claires d'abord, puis l'offre au choix (son prix au 100 ml dépend du produit choisi)
    assert.deepEqual(sorted.map((i) => i.id), [walmart.id, tradition.id, choix.id]);
  });

  it("poulet : en $/lb, le souvlaki « 1,69 $/ch. » ne s'intercale plus entre les pilons à 1,68 et 1,69 $/lb", () => {
    const sheng = offer("Marché Sheng Tai", "PILONS DE POULET", 1.68, { post: "/lb" });
    const souvlaki = offer("Pasquier", "Souvlaki de poulet mariné", 1.69, { post: "/ch.", description: "200 g" });
    const ct = offer("Marche C & T", "Pilon de poulet frais", 1.69, { post: "/lb" });
    const kim = offer("Kim Phat", "PILONS DE POULET FRAIS", 1.79, { post: "/lb" });
    const { sorted, best } = assertHeaderIsCardOne([souvlaki, kim, ct, sheng]);
    assert.equal(best.label, "1,68\u00A0$/lb");
    assert.deepEqual(sorted.slice(0, 3).map((i) => i.id), [sheng.id, ct.id, kim.id]);
    assert.equal(sorted[3].id, souvlaki.id); // 0,84 $/100 g
  });

  it("poulet halal : l'en-tête montre 1,95 $/lb (Adonis), la carte nº 1, pas 10,00 $", () => {
    const adonis = offer("Adonis", "pilons de poulet Halal", 1.95, { post: "/lb" });
    const provigo = offer("Provigo", "POULET PIQUANT CROUSTILLANT ZABIHA HALAL, 700-750 G", 10);
    const pc = offer("le Choix du Président", "Poulet barbecue halal PC", null, { priceDisplay: "Voir circulaire" });
    const { sorted, best } = assertHeaderIsCardOne([provigo, pc, adonis]);
    assert.equal(best.label, "1,95\u00A0$/lb");
    assert.equal(sorted.at(-1)?.id, pc.id, "sans prix : en dernier");
  });

  it("fromage râpé : le lot « 400 g, râpé 300 ou 320 g OU Philadelphia » n'est jamais nº 1", () => {
    const lot = offer("IGA", "P'TIT QUÉBEC FROMAGE (400g), FROMAGE RÂPÉ (300 ou 320 g) OU PHILADELPHIA (250 g)", 4.97);
    const walmart = offer("Walmart", "Fromage P'tit Québec râpé 320 g", 5.48);
    const tau = offer("MarchesTAU", "FROMAGE RÂPÉ SAPUTO 320 g", 5.99);
    const { best, sorted } = assertHeaderIsCardOne([lot, tau, walmart]);
    assert.equal(best.item.id, walmart.id);
    assert.equal(sorted.at(-1)?.id, lot.id);
  });

  it("le format le plus courant passe d'abord : 3 offres au volume devant 1 offre au poids", () => {
    const a = offer("A", "Jus d'orange 1,75 L", 3.99);
    const b = offer("B", "Jus d'orange 2 L", 4.49);
    const c = offer("C", "Jus d'orange 946 ml", 2.49);
    const poudre = offer("D", "Cristaux saveur orange 80 g", 0.99);
    assert.equal(primaryUnitRank([a, b, c, poudre]), 1);
    const { sorted } = assertHeaderIsCardOne([poudre, a, b, c]);
    assert.equal(sorted.at(-1)?.id, poudre.id);
  });

  it("l'en-tête reste le meilleur prix unitaire même quand on trie par rabais", () => {
    const cher = offer("A", "Beurre 250 g", 3.49);
    const bon = offer("B", "Beurre 454 g", 4.44);
    cher.discountPercent = 40;
    bon.discountPercent = 5;
    assert.equal(sortCompareItems([bon, cher], "discount")[0].id, cher.id);
    assert.equal(cheapestOfferSummary([bon, cher])?.item.id, bon.id);
  });

  it("sac de 1 kg à 14,99 $ : l'en-tête donne aussi son prix au 100 g ; un prix au poids n'en a pas besoin", () => {
    const sac = offer("Super C", "fromage râpé Mozzarellissima Saputo 1 kg", 14.99);
    const best = cheapestOfferSummary([sac]);
    assert.equal(best?.label, "14,99\u00A0$");
    assert.equal(best?.unitLabel, "1,50\u00A0$/100 g");
    assert.equal(cheapestOfferSummary([offer("A", "Pilons de poulet", 1.68, { post: "/lb" })])?.unitLabel, null);
  });

  it("aucun prix : pas de « Meilleur prix »", () => {
    assert.equal(cheapestOfferSummary([offer("A", "Poulet BBQ", null, { priceDisplay: "Voir circulaire" })]), null);
  });

  it("le menu de tri dit ce que fait le tri par défaut", () => {
    const def = COMPARE_SORT_OPTIONS.find((o) => o.value === "price");
    assert.match(def?.label ?? "", /Meilleur prix/);
    assert.doesNotMatch(def?.label ?? "", /croissant/);
  });
});

describe("Audit §6.2 — offres « au choix » dont le prix unitaire dépend du produit choisi", () => {
  const cases: Array<[string, boolean]> = [
    ["MONSTER (473 mL) ou RED BULL (355 mL) Boisson énergisante", true],
    ["P'TIT QUÉBEC FROMAGE (400g), FROMAGE RÂPÉ (300 ou 320 g) OU PHILADELPHIA (250 g)", true],
    ["FROMAGE RÂPÉ OU EN BARRES PC® 250-400 G OU MOZZARELLAISSIMA", true],
    ["BEURRE SELECTION | SELECTION BUTTER 454 G", false],
    ["Boisson énergisante Red Bull 12 x 355 ml", false],
    ["POMMES GALA OU MCINTOSH 3 lb", false],
    ["LAIT OU LAIT AU CHOCOLAT LACTANTIA ULTRA PUR 2 L", false],
    // Un poids variable du même produit n'est pas un choix entre produits
    ["POULET PIQUANT CROUSTILLANT ZABIHA HALAL, 700-750 G", false],
  ];
  for (const [name, expected] of cases) {
    it(`${expected ? "au choix" : "clair"} : ${name}`, () => {
      assert.equal(hasAmbiguousUnitPrice({ name }), expected);
    });
  }
});
