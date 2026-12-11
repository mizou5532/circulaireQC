import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hasOfferScoreEvidence, offerScoreText } from "../offer-score";

const base = {
  name: "Biscuits variés",
  price: 3.49,
  originalPrice: null,
  discountPercent: null,
  unitInfo: null,
  description: null,
  saleStory: null,
  postPriceText: null,
  loyaltyInfo: null,
  shrinkflation: null,
  aisle: "Garde-manger",
} as const;

describe("audit 11 déc. (M4) : plus de 5,4/10 par défaut", () => {
  it("sans rabais ni repère, pas de note", () => {
    assert.equal(hasOfferScoreEvidence({ ...base }), false);
    assert.equal(offerScoreText({ ...base }), "—");
  });
  it("avec un rabais, une vraie note", () => {
    const it2 = { ...base, originalPrice: 6.99, discountPercent: 50 };
    assert.equal(hasOfferScoreEvidence(it2), true);
    assert.notEqual(offerScoreText(it2), "—");
  });
  it("un petit rabais compte même si la note reste 5,4", () => {
    assert.equal(hasOfferScoreEvidence({ ...base, discountPercent: 10 }), true);
  });
});
