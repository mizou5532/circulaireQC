import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bannerRelevanceRank, isGroceryBanner, isPharmacyBanner } from "../banner-kind";

describe("audit 11 déc. (I6) : onglets Épiceries QC et Pharmacies", () => {
  it("les pharmacies vont dans Pharmacies, pas dans Épiceries", () => {
    for (const m of ["Jean Coutu", "Pharmaprix", "Brunet", "Familiprix", "Uniprix", "Proxim"]) {
      assert.equal(isPharmacyBanner(m), true, m);
      assert.equal(isGroceryBanner(m, true), false, m);
    }
  });
  it("Avril et Rachelle-Béry ne sont pas des pharmacies", () => {
    assert.equal(isPharmacyBanner("Avril"), false);
    assert.equal(isPharmacyBanner("Rachelle-Béry"), false);
    assert.equal(isGroceryBanner("Avril", true), true);
  });
  it("Canadian Tire, dépanneurs et restaurants ne sont pas des épiceries", () => {
    for (const m of ["Canadian Tire", "Couche-Tard", "Circle K", "Subway", "McDonald's", "Tim Hortons"]) {
      assert.equal(isGroceryBanner(m, true), false, m);
    }
  });
  it("les vraies épiceries restent", () => {
    for (const m of ["Maxi", "Super C", "Metro", "IGA", "Provigo", "Walmart", "Marché Adonis"]) {
      assert.equal(isGroceryBanner(m, true), true, m);
    }
    assert.equal(isGroceryBanner("Maxi", false), false);
  });
});


it("M9 : à l'accueil, une épicerie passe avant une pharmacie à son dernier jour", () => {
  assert.ok(bannerRelevanceRank("Maxi", true) < bannerRelevanceRank("Pharmaprix", true));
  assert.ok(bannerRelevanceRank("IGA", true) < bannerRelevanceRank("Canadian Tire", false));
  assert.ok(bannerRelevanceRank("Canadian Tire", false) < bannerRelevanceRank("Jean Coutu", false));
});
