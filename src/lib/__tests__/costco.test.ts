import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COSTCO_LOGO_URL, parseCostcoCaption } from "../costco";
import { estimateQuickDealScore10 } from "../pricing";

describe("costco.ts — CocoQuebec warehouse price & instant rebate parsing", () => {
  const defaultExpiry = "2026-12-06T23:59:59-05:00";

  it("uses the authentic official HD Costco SVG logo", () => {
    assert.equal(COSTCO_LOGO_URL, "/icons/logos/costco.svg");
  });

  it("detects variable-weight rebate-only offers (e.g. $5 off chicken breast) WITHOUT faking a $5 selling price", () => {
    const parsed = parseCostcoCaption(
      "55503 POITRINE DE POULET DÉSOSSÉE SANS PEAU ($5.00 INSTANT SAVINGS EXPIRES ON 2026-12-04)",
      defaultExpiry
    );
    assert.ok(parsed, "Should parse variable-weight Costco instant rebate");
    assert.equal(parsed.sku, "55503");
    assert.equal(parsed.price, null);
    assert.equal(parsed.originalPrice, null);
    assert.equal(parsed.discountPercent, null);
    assert.equal(parsed.isRebateOnly, true);
    assert.equal(parsed.instantRebateAmount, 5);
    assert.equal(parsed.priceDisplay, "-5,00\u00A0$ / paq.");
    assert.equal(parsed.validTo, "2026-12-04T23:59:59-05:00");

    // Ensure deal score never inflates a rebate-only item to 9/10
    const score = estimateQuickDealScore10({
      name: parsed.name,
      price: parsed.price,
      originalPrice: parsed.originalPrice,
      discountPercent: parsed.discountPercent,
      unitInfo: null,
      description: null,
      saleStory: parsed.saleStory,
      postPriceText: null,
      loyaltyInfo: null,
      shrinkflation: null,
      aisle: "Viandes & poissons",
      isRebateOnly: parsed.isRebateOnly,
    });
    assert.equal(score, 5.0);
  });

  it("detects outside-parentheses rebate-only formats (-$4.00 or $5.00 OFF AT REGISTER)", () => {
    const p1 = parseCostcoCaption("12345 SAUMON ATLANTIQUE FRAIS -$4.00", defaultExpiry);
    assert.ok(p1);
    assert.equal(p1.isRebateOnly, true);
    assert.equal(p1.price, null);
    assert.equal(p1.instantRebateAmount, 4);
    assert.equal(p1.priceDisplay, "-4,00\u00A0$ / paq.");

    const p2 = parseCostcoCaption("55503 POITRINE DE POULET $5.00 OFF AT REGISTER", defaultExpiry);
    assert.ok(p2);
    assert.equal(p2.isRebateOnly, true);
    assert.equal(p2.price, null);
    assert.equal(p2.instantRebateAmount, 5);
  });

  it("parses fixed-price Costco items with instant savings accurately", () => {
    const parsed = parseCostcoCaption(
      "1753463 CETAPHIL LOTION 1L ($6.00 INSTANT SAVINGS EXPIRES ON 2026-12-20) $23.99",
      defaultExpiry
    );
    assert.ok(parsed);
    assert.equal(parsed.sku, "1753463");
    assert.equal(parsed.isRebateOnly, false);
    assert.equal(parsed.price, 23.99);
    assert.equal(parsed.originalPrice, 29.99);
    assert.equal(parsed.discountPercent, 20);
    assert.equal(parsed.instantRebateAmount, 6);
    assert.equal(parsed.validTo, "2026-12-20T23:59:59-05:00");
  });

  it("parses regular fixed-price Costco items without instant savings", () => {
    const parsed = parseCostcoCaption(
      "998234 KIRKLAND SIGNATURE BEURRE SALÉ 454 G $5.49",
      defaultExpiry
    );
    assert.ok(parsed);
    assert.equal(parsed.isRebateOnly, false);
    assert.equal(parsed.price, 5.49);
    assert.equal(parsed.originalPrice, null);
    assert.equal(parsed.discountPercent, null);
  });
});
