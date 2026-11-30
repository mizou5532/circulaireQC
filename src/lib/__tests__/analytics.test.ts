import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeProductSimilarity, isWithinPriceFence } from "../analytics";

describe("analytics.ts — ONS outlier price fence & product similarity", () => {
  it("rejects impossible outlier prices outside 0.48x–2.15x anchor range", () => {
    assert.equal(isWithinPriceFence(8.98, 8.98), true);
    assert.equal(isWithinPriceFence(6.99, 8.98), true);
    assert.equal(isWithinPriceFence(14.99, 8.98), true);
    // Reject $2.59 soup and $59.99 wholesale box against $8.98 Flamingo chicken wings
    assert.equal(isWithinPriceFence(2.59, 8.98), false);
    assert.equal(isWithinPriceFence(59.99, 8.98), false);
    assert.equal(isWithinPriceFence(0, 8.98), false);
  });

  it("matches exact brand + product strongly and rejects generic single-word false matches", () => {
    const exact = computeProductSimilarity(
      "Ailes de poulet Flamingo 550 g",
      "Ailes de poulet épicées Flamingo 550 g"
    );
    assert.equal(exact.exactBrandMatch, true);
    assert.ok(exact.score >= 0.7, `Expected >= 0.7, got ${exact.score}`);

    const wrongProduct = computeProductSimilarity(
      "Ailes de poulet Flamingo 550 g",
      "Soupe au poulet et nouilles Campbell's"
    );
    assert.equal(wrongProduct.exactBrandMatch, false);
    assert.ok(wrongProduct.score < 0.35, `Expected < 0.35, got ${wrongProduct.score}`);
  });

  it("penalizes competing explicit brands for strict history matching", () => {
    const diffBrand = computeProductSimilarity(
      "Beurre salé Lactantia 454 g",
      "Beurre salé Natrel 454 g"
    );
    assert.equal(diffBrand.exactBrandMatch, false);
    assert.ok(diffBrand.score <= 0.35);
  });
});
