import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isGroceryBanner, isPharmacyBanner } from "../banner-kind";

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
