import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computePageTileUrls } from "../flyer-gestures";
import {
  clampStripZoom,
  itemBox,
  itemsByPageIndex,
  nextStripZoom,
  pageAspect,
  pageTiles,
  pickTileLevel,
} from "../flyer-strip";

/** Vraies mesures d'une circulaire de Maxi (24 au 30 déc. 2026) : 13 pages, 7 grosseurs d'image. */
const maxi = {
  path: "flyers/exemple/",
  width: 26214,
  height: 4096,
  resolutions: [11.997254004576659, 8.098239110287302, 5.429577464788732, 3.699929428369795, 2.329926228779664, 1.5499320049665937, 1],
};
const page1 = { left: 0, right: 1843, top: 0, bottom: -4096 };
const page3 = { left: 3686, right: 5734, top: 0, bottom: -4096 };

describe("Lecteur Vitrine : grosseur des images", () => {
  it("prend l'image la plus légère qui reste nette", () => {
    // Page de 256 px de large sur ordinateur : 1843 / 5,43 = 339 px suffisent, 1843 / 8,10 = 228 px non.
    assert.equal(pickTileLevel(maxi.resolutions, page1, 256, 1), 2);
    // Téléphone de 390 px à 3 pixels réels par pixel : il en faut 1112, 1843 / 1,55 = 1189 suffit.
    assert.equal(pickTileLevel(maxi.resolutions, page1, 390, 3), 5);
    // Très agrandi : la plus fine, même si elle ne suffit plus.
    assert.equal(pickTileLevel(maxi.resolutions, page1, 3000, 2), 6);
  });

  it("supporte une circulaire à une seule grosseur, ou sans image", () => {
    assert.equal(pickTileLevel([1], page1, 200, 1), 0);
    assert.equal(pickTileLevel([], page1, 200, 1), 0);
    assert.deepEqual(pageTiles({ ...maxi, resolutions: [] }, page1, 0), []);
    assert.deepEqual(pageTiles({ ...maxi, path: null }, page1, 6), []);
  });
});

describe("Lecteur Vitrine : morceaux d'image d'une page", () => {
  it("demande exactement les mêmes images que le lecteur classique, au niveau le plus fin", () => {
    for (const page of [page1, page3]) {
      const ours = pageTiles(maxi, page, 6).map((t) => t.url).sort();
      assert.deepEqual(ours, computePageTileUrls(maxi, page).sort());
    }
  });

  it("couvre toute la page, sans trou, à chaque grosseur", () => {
    for (let level = 0; level < maxi.resolutions.length; level += 1) {
      for (const page of [page1, page3]) {
        const tiles = pageTiles(maxi, page, level);
        assert.ok(tiles.length > 0);
        assert.ok(Math.min(...tiles.map((t) => t.left)) <= 0.001, `gauche, niveau ${level}`);
        assert.ok(Math.min(...tiles.map((t) => t.top)) <= 0.001, `haut, niveau ${level}`);
        assert.ok(Math.max(...tiles.map((t) => t.left + t.width)) >= 99.9, `droite, niveau ${level}`);
        assert.ok(Math.max(...tiles.map((t) => t.top + t.height)) >= 99.9, `bas, niveau ${level}`);
      }
    }
  });

  it("charge beaucoup moins d'images à la taille d'ouverture", () => {
    const light = pageTiles(maxi, page1, pickTileLevel(maxi.resolutions, page1, 256, 1)).length;
    assert.ok(light * 10 < computePageTileUrls(maxi, page1).length, `${light} morceaux`);
  });
});

describe("Lecteur Vitrine : produits et pages", () => {
  it("place un produit en pourcentage de sa page", () => {
    const box = itemBox({ left: 3686 + 512, right: 3686 + 1024, top: -1024, bottom: -2048 }, page3);
    assert.deepEqual(box, { left: 25, top: 25, width: 25, height: 25 });
    assert.equal(pageAspect(page3), 0.5);
  });

  it("range chaque produit dans une seule page", () => {
    const pages = [page1, { ...page1, left: 1843, right: 3686 }, page3];
    const items = [
      { id: 1, left: 100, right: 300 },
      // À cheval sur deux pages : le centre décide.
      { id: 2, left: 1700, right: 2100 },
      { id: 3, left: 5000, right: 5200 },
      { id: 4, left: 90000, right: 90100 },
    ];
    assert.deepEqual(
      itemsByPageIndex(pages, items).map((l) => l.map((i) => i.id)),
      [[1], [2], [3]]
    );
  });

  it("garde le zoom dans ses limites et suit des paliers ronds", () => {
    assert.equal(clampStripZoom(0.1), 0.5);
    assert.equal(clampStripZoom(12), 5);
    assert.equal(clampStripZoom(Number.NaN), 1);
    assert.equal(nextStripZoom(1, 1), 1.25);
    assert.equal(nextStripZoom(1, -1), 0.75);
    assert.equal(nextStripZoom(1.37, 1), 1.5);
    assert.equal(nextStripZoom(1.37, -1), 1.25);
    assert.equal(nextStripZoom(5, 1), 5);
    assert.equal(nextStripZoom(0.5, -1), 0.5);
  });
});
