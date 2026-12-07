import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collapsePriceVariants, dedupeFlyerItems } from "../dedupe";
import { isFlyerLinkHotspot } from "../flipp";
import {
  emptyFlyerPages,
  formatPageList,
  groupItemsByPage,
  pageForItemCenter,
} from "../flyer-pages";
import type { FlyerItem, FlyerPage } from "../types";

/**
 * Audit déc. 2026 (§3.2, §8.4) : « somme des pages ≠ total » (IGA 461 vs 364, Walmart 643 vs 471…).
 * Cause : le total comptait les articles uniques, mais chaque page comptait les articles BRUTS
 * (doublons FR/EN, variantes de prix) et un article pile sur la couture comptait dans deux pages.
 * §8.1 : les pages sans offre (Metro festif, pages 11 à 15) doivent être signalées.
 */

const PAGE_W = 2304;
function makePages(count: number): FlyerPage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: 100 + i,
    page: i + 1,
    name: `Page ${i + 1}`,
    left: i * PAGE_W,
    right: (i + 1) * PAGE_W,
    top: 0,
    bottom: -2560,
  }));
}

function makeItem(id: number, name: string, price: number, pageNumber?: number): FlyerItem {
  return {
    id,
    flyerId: 8253412,
    merchant: "IGA",
    merchantId: 2,
    merchantLogo: null,
    name,
    price,
    originalPrice: null,
    priceDisplay: null,
    validFrom: "2026-12-03T05:00:00.000Z",
    validTo: "2026-12-10T04:59:59.000Z",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    pageNumber,
  } as unknown as FlyerItem;
}

describe("Audit §3.2 / §8.4 — chaque article compte dans UNE seule page", () => {
  const pages = makePages(3);

  it("un article pile sur la couture va à une seule page (celle de droite)", () => {
    assert.equal(pageForItemCenter(pages, PAGE_W)?.page, 2);
    assert.equal(pageForItemCenter(pages, 2 * PAGE_W)?.page, 3);
  });

  it("un article dans une page va à cette page", () => {
    assert.equal(pageForItemCenter(pages, 1000)?.page, 1);
    assert.equal(pageForItemCenter(pages, PAGE_W + 10)?.page, 2);
  });

  it("hors des pages : la page la plus proche, plus jamais la page 1 par défaut", () => {
    assert.equal(pageForItemCenter(pages, 3 * PAGE_W)?.page, 3, "bord droit de la dernière page");
    assert.equal(pageForItemCenter(pages, 3 * PAGE_W + 500)?.page, 3);
    assert.equal(pageForItemCenter(pages, -40)?.page, 1);
    assert.equal(pageForItemCenter(pages, Number.NaN)?.page, 1);
    assert.equal(pageForItemCenter([], 10), undefined);
  });

  it("la somme des pages égale le total d'articles uniques (doublons FR/EN regroupés)", () => {
    const raw = [
      makeItem(1, "POITRINES DE POULET", 4.99, 2),
      makeItem(2, "POITRINES DE POULET", 4.99, 2), // doublon (version anglaise du même article)
      makeItem(3, "LAIT 2 %", 5.49, 3),
      makeItem(4, "LAIT 2 %", 5.49, 3),
      makeItem(5, "BEURRE SALÉ", 4.44, 1),
      makeItem(6, "PAIN TRANCHÉ", 2.99), // sans page connue → première page
      makeItem(7, "CAFÉ MOULU", 9.99, 42), // page inconnue → première page
    ];
    const unique = collapsePriceVariants(dedupeFlyerItems(raw));
    const byPage = groupItemsByPage(pages, unique);
    const sum = [...byPage.values()].reduce((n, list) => n + list.length, 0);
    assert.equal(unique.length, 5);
    assert.equal(sum, unique.length, "somme des pages = total annoncé");
    // Ancien calcul (articles bruts par page) : 7 ≠ 5, l'écart signalé par l'audit.
    assert.notEqual(raw.length, unique.length);
  });
});

describe("Audit §8.1 — pages sans offre repérée", () => {
  it("Metro festif : les pages 8, 9 et 11 à 15 sont signalées", () => {
    const pages = makePages(15);
    const items = [1, 2, 3, 3, 4, 5, 6, 7, 10].map((pg, i) => makeItem(i + 1, `Produit ${i}`, 1 + i, pg));
    const empty = emptyFlyerPages(groupItemsByPage(pages, items));
    assert.deepEqual(empty, [8, 9, 11, 12, 13, 14, 15]);
    assert.equal(formatPageList(empty), "8, 9 et 11 à 15");
  });

  it("formatPageList écrit les pages comme une personne", () => {
    assert.equal(formatPageList([]), "");
    assert.equal(formatPageList([3]), "3");
    assert.equal(formatPageList([3, 4]), "3 et 4");
    assert.equal(formatPageList([3, 4, 19]), "3, 4 et 19");
    assert.equal(formatPageList([11, 12, 13]), "11 à 13");
    assert.equal(formatPageList([15, 8, 9, 8, 11, 12, 13, 14]), "8, 9 et 11 à 15");
  });

  it("aucune page vide quand chaque page a une offre", () => {
    const pages = makePages(2);
    const items = [makeItem(1, "A", 1, 1), makeItem(2, "B", 2, 2)];
    assert.deepEqual(emptyFlyerPages(groupItemsByPage(pages, items)), []);
  });
});

describe("Audit §8.1 / §8.2 — liens et visuels publicitaires exclus des produits", () => {
  it("les zones cliquables sans prix ne sont pas des produits (vraies données Flipp)", () => {
    for (const name of ["cliquez ici", "viande", "sucrer", "livraison", "jours pour moi"]) {
      assert.equal(isFlyerLinkHotspot({ display_type: 5, price: "", name }), true, name);
    }
  });

  it("les visuels « Banner - … » de Walmart sont exclus, même sans marque de Flipp", () => {
    assert.equal(isFlyerLinkHotspot({ display_type: 5, price: "", name: "Banner - Pet items" }), true);
    assert.equal(isFlyerLinkHotspot({ display_type: 1, price: null, name: "Banner - Delivery" }), true);
  });

  it("un vrai produit sans prix reste (« Voir circulaire ») et une zone avec prix aussi", () => {
    assert.equal(
      isFlyerLinkHotspot({ display_type: 1, price: "", name: "BOUCHÉES DE POULET MIEL ÉPICÉE ET BACON" }),
      false
    );
    assert.equal(isFlyerLinkHotspot({ display_type: 5, price: "4.99", name: "TARTE PACANES" }), false);
    assert.equal(isFlyerLinkHotspot({ display_type: 1, price: "", name: "Bannerman sardines" }), false);
  });
});
