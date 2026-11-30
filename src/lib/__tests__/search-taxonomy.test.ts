import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRefinementSteps,
  classifyItemAttributes,
  resolveHighResBannerLogo,
  resolveStoreProductUrl,
} from "../search-taxonomy";
import type { FlyerItem } from "../types";

function makeFlyerItem(name: string, extra: Partial<FlyerItem> = {}): FlyerItem {
  return {
    id: Math.floor(Math.random() * 100000),
    flyerId: 1,
    merchant: "Maxi",
    name,
    brand: null,
    description: null,
    saleStory: null,
    price: 5.99,
    originalPrice: null,
    priceDisplay: "5,99 $",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 100,
    top: 100,
    bottom: 0,
    aisle: "Viandes & poissons",
    normalizedKey: "test",
    unitInfo: null,
    discountPercent: null,
    ...extra,
  };
}

describe("search-taxonomy.ts — resolveHighResBannerLogo", () => {
  it("resolves HD local SVGs for major Quebec banners", () => {
    assert.equal(resolveHighResBannerLogo("Walmart", "https://blurry.jpg"), "/icons/logos/walmart.svg");
    assert.equal(resolveHighResBannerLogo("Maxi & Cie", "https://blurry.jpg"), "/icons/logos/maxi.svg");
    assert.equal(resolveHighResBannerLogo("Pharmaprix", null), "/icons/logos/pharmaprix.svg");
    assert.equal(resolveHighResBannerLogo("Marché Adonis", null), "/icons/logos/adonis.svg");
    assert.equal(resolveHighResBannerLogo("IGA Extra", null), "/icons/logos/iga.svg");
  });

  it("does not false-match short banner keys like 'iga' inside unrelated words", () => {
    assert.equal(
      resolveHighResBannerLogo("Boulangerie Rigatoni", "https://fallback.png"),
      "https://fallback.png"
    );
  });
});

describe("search-taxonomy.ts — resolveStoreProductUrl", () => {
  it("prefers direct Flipp ttm_url when available and upgrades http to https", () => {
    const res = resolveStoreProductUrl("Walmart", "Beurre", "http://www.walmart.ca/ip/123");
    assert.ok(res);
    assert.equal(res.isDirect, true);
    assert.equal(res.url, "https://www.walmart.ca/ip/123");
  });

  it("builds official Quebec French store search URLs when no direct link exists", () => {
    const res = resolveStoreProductUrl("Maxi", "Beurre Lactantia 454 g");
    assert.ok(res);
    assert.equal(res.isDirect, false);
    assert.ok(res.url.startsWith("https://www.maxi.ca/fr/search?search-bar="));
  });
});

describe("search-taxonomy.ts — classifyItemAttributes & buildRefinementSteps", () => {
  it("separates fresh boneless skinless chicken from deli slices and frozen nuggets", () => {
    const raw = classifyItemAttributes(
      makeFlyerItem("Poitrine de poulet désossée sans peau", { postPriceText: "/lb" })
    );
    assert.equal(raw.prepForm, "raw_fresh");
    assert.equal(raw.boneStyle, "boneless");
    assert.equal(raw.skinStyle, "skinless");
    assert.equal(raw.pricingMode, "per_weight");

    const deli = classifyItemAttributes(
      makeFlyerItem("Poitrine de poulet rôtie tranchée charcuterie 175 g")
    );
    assert.equal(deli.prepForm, "deli_sliced");

    const frozen = classifyItemAttributes(makeFlyerItem("Pépites de poulet panées surgelées 700 g"));
    assert.equal(frozen.prepForm, "breaded_frozen");
  });

  it("generates contextual refinement steps when multiple prep forms exist", () => {
    const items = [
      makeFlyerItem("Poitrine de poulet désossée sans peau", { postPriceText: "/lb" }),
      makeFlyerItem("Pépites de poulet panées surgelées 700 g"),
      makeFlyerItem("Poitrine de poulet tranchée charcuterie"),
    ];
    const steps = buildRefinementSteps(items, {});
    assert.ok(steps.some((s) => s.key === "prepForm"));
  });
});
