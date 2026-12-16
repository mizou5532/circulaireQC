import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collapsePriceVariants, dedupeFlyerItems, sortFlyerItemsStable } from "../dedupe";
import { flippSearchTruncation } from "../flipp";
import type { FlyerItem } from "../types";

/**
 * Audit déc. 2026 (§3.1) : Flipp renvoie toujours le même lot d'articles pour « poulet », mais dans
 * un ordre différent à chaque appel (vérifié : 5 appels, même ensemble de 150 articles, 4 ordres).
 * Le regroupement des doublons gardait le PREMIER vu : le nombre d'offres changeait d'un chargement
 * à l'autre (146, 147, 148). Le même lot doit toujours donner le même résultat.
 */
function item(partial: Partial<FlyerItem> & Pick<FlyerItem, "id" | "name" | "price">): FlyerItem {
  return {
    flyerId: 1,
    merchant: "Metro",
    brand: null,
    description: null,
    saleStory: null,
    originalPrice: null,
    priceDisplay: partial.price === null ? "Voir en magasin" : `${partial.price.toFixed(2).replace(".", ",")} $`,
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Viandes & poissons",
    normalizedKey: partial.name.toLowerCase(),
    unitInfo: null,
    discountPercent: null,
    ...partial,
  };
}

/** Toutes les permutations d'une petite liste. */
function permutations<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((x, i) =>
    permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])
  );
}

/** Même chaîne que la recherche : ordre stable, doublons retirés, variantes de prix regroupées. */
function pipeline(items: FlyerItem[]): string {
  const out = collapsePriceVariants(dedupeFlyerItems(sortFlyerItemsStable(items)));
  return JSON.stringify(out.map((i) => [i.id, i.flyerId, i.price, (i.priceVariants ?? []).map((v) => v.id)]));
}

describe("Audit §3.1 — même lot d'articles Flipp = même résultat, quel que soit l'ordre reçu", () => {
  // Metro : circulaire régulier (1) et festif (2). Le poulet entier 3,99 $ est dans les deux ;
  // le régulier a aussi un format à 4,99 $.
  const lot = [
    item({ id: 11, flyerId: 1, name: "Poulet entier frais", price: 3.99 }),
    item({ id: 21, flyerId: 2, name: "POULET ENTIER FRAIS", price: 3.99 }),
    item({ id: 12, flyerId: 1, name: "Poulet entier frais", price: 4.99 }),
    item({ id: 31, flyerId: 3, merchant: "IGA", name: "Poitrines de poulet", price: 5.99 }),
  ];

  it("les 24 ordres possibles donnent exactement les mêmes cartes", () => {
    const results = new Set(permutations(lot).map(pipeline));
    assert.equal(results.size, 1, `résultats différents selon l'ordre : ${[...results].join(" ≠ ")}`);
  });

  it("le doublon gardé est toujours le même (plus petit circulaire, puis plus petit numéro)", () => {
    for (const order of permutations(lot)) {
      const kept = dedupeFlyerItems(order).filter((i) => i.price === 3.99);
      assert.equal(kept.length, 1);
      assert.equal(kept[0].id, 11);
    }
  });

  it("ordre stable : par circulaire puis numéro d'article", () => {
    const shuffled = [lot[3], lot[2], lot[1], lot[0]];
    assert.deepEqual(
      sortFlyerItemsStable(shuffled).map((i) => i.id),
      [11, 12, 21, 31]
    );
  });
});

describe("Audit §3.1 — Flipp coupe la liste à 150 : l'écran doit le savoir", () => {
  const facets = (total: number) => ({
    filters: [
      {
        key: "type",
        data: { values: [{ id: "all", count: total + 500 }, { id: "flyer_items", count: total }] },
      },
    ],
  });
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

  it("« poulet » : 150 renvoyés sur 186 trouvés → coupé", () => {
    assert.deepEqual(flippSearchTruncation({ items: items(150), facets: facets(186) }), { shown: 150, total: 186 });
  });

  it("sous le plafond, jamais « coupé » (même si le décompte de Flipp est plus grand)", () => {
    // « lait » : Flipp annonce 143 articles de circulaires mais n'en renvoie que 21 (pas une coupure).
    assert.equal(flippSearchTruncation({ items: items(21), facets: facets(143) }), null);
    assert.equal(flippSearchTruncation({ items: items(150), facets: facets(150) }), null);
  });

  it("au plafond SANS facette : « possiblement tronqué », pas un silence (audit 16 déc., 5.B9)", () => {
    assert.deepEqual(flippSearchTruncation({ items: items(150) }), {
      shown: 150,
      total: 150,
      possible: true,
    });
  });
});
