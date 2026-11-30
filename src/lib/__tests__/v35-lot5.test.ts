import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estimatePromoCycleWeeks } from "../analytics";
import { computeFlyerFitBox, computePageTileUrls } from "../flyer-gestures";
import { RANGE_TO_MONTHS } from "../statcan-qc";

describe("V3.5 Lot 5 — [P1-13] Lecteur responsive", () => {
  it("bureau 1440×920 : la page utilise toute la largeur disponible (plus de 840 px figés)", () => {
    const box = computeFlyerFitBox({ containerW: 1100, viewportW: 1440, viewportH: 920, isFullscreen: false });
    assert.equal(box.w, 1060);
    assert.equal(box.h, 1696); // page étroite et haute : défile naturellement au lieu d'être minuscule
  });

  it("plein écran : quasi tout l'écran", () => {
    const box = computeFlyerFitBox({ containerW: 1920, viewportW: 1920, viewportH: 1080, isFullscreen: true });
    assert.equal(box.w, 1872);
    assert.equal(box.h, 1008);
  });

  it("mobile 390×844 : largeur du téléphone, hauteur raisonnable", () => {
    const box = computeFlyerFitBox({ containerW: 390, viewportW: 390, viewportH: 844, isFullscreen: false });
    assert.equal(box.w, 366);
    assert.ok(box.h >= 420 && box.h <= 1000);
  });

  it("avant mesure (SSR) : anciens défauts sûrs", () => {
    assert.deepEqual(computeFlyerFitBox({ containerW: 0, viewportW: 0, viewportH: 0, isFullscreen: false }), { w: 840, h: 680 });
  });

  it("URLs de tuiles de la page suivante (préchargement P+1) au format Wishabi TMS", () => {
    const urls = computePageTileUrls(
      { path: "/flyers/123/", width: 1024, height: 1024, resolutions: [2, 1] },
      { left: 0, right: 512, top: 0, bottom: -512 }
    );
    assert.equal(urls.length, 4);
    assert.ok(urls.every((u) => u.startsWith("https://f.wishabi.net/flyers/123/1_")));
    assert.deepEqual(computePageTileUrls({ path: null, width: 1, height: 1, resolutions: [] }, { left: 0, right: 1, top: 0, bottom: -1 }), []);
  });
});

describe("V3.5 Lot 5 — [P1-15] Fiche produit honnête", () => {
  it("StatCan : l'onglet « 3 mois » = 3 mois (et non 5)", () => {
    assert.equal(RANGE_TO_MONTHS["90d"], 3);
    assert.equal(RANGE_TO_MONTHS["180d"], 6);
    assert.equal(RANGE_TO_MONTHS["365d"], 12);
  });

  it("cycle promo : « en cours d'observation » (null) avec moins de 4 semaines réelles", () => {
    assert.equal(estimatePromoCycleWeeks([{ week: "2026-W46", price: 4.97 }, { week: "2026-W47", price: 5.99 }]), null);
  });

  it("cycle promo calculé seulement avec ≥ 4 semaines et ≥ 2 semaines en promo", () => {
    const rows = [
      { week: "2026-W40", price: 3.99 },
      { week: "2026-W41", price: 5.99 },
      { week: "2026-W42", price: 5.99 },
      { week: "2026-W43", price: 3.99 },
      { week: "2026-W44", price: 5.99 },
      { week: "2026-W45", price: 5.99 },
      { week: "2026-W46", price: 3.99 },
    ];
    assert.equal(estimatePromoCycleWeeks(rows), 3);
    assert.equal(
      estimatePromoCycleWeeks(rows.map((r) => ({ ...r, price: 5.99 }))),
      null
    );
  });
});
