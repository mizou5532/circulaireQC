import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pickDefaultLeftFlyer, pickDefaultRightFlyer, shortFlyerChoices } from "../split-flyers";
import type { FavoriteMerchant, FlyerSummary } from "../types";

let nextId = 1;
const flyer = (merchant: string, extra: Partial<FlyerSummary> = {}): FlyerSummary =>
  ({
    id: nextId++,
    merchant,
    merchantId: nextId * 10,
    merchantLogo: null,
    name: "Weekly Flyer",
    validFrom: "2026-12-24T00:00:00-05:00",
    validTo: "2026-12-30T23:59:59-05:00",
    isMajorQuebecGrocery: true,
    status: "active",
    path: "flyers/x/",
    resolutions: [2, 1],
    ...extra,
  }) as FlyerSummary;
const likes = (merchantName: string) => ({ merchantId: 1, merchantName, merchantLogo: null }) as FavoriteMerchant;

describe("Deux circulaires : lesquelles ouvrir", () => {
  it("prend d'abord mes magasins, et deux magasins différents", () => {
    const all = [flyer("IGA"), flyer("Maxi"), flyer("Maxi"), flyer("Metro")];
    const left = pickDefaultLeftFlyer(all, [likes("Maxi"), likes("Metro")]);
    assert.equal(left?.merchant, "Maxi");
    assert.equal(pickDefaultRightFlyer(all, left, [likes("Maxi"), likes("Metro")])?.merchant, "Metro");
    assert.equal(pickDefaultRightFlyer(all, left, [])?.merchant, "IGA");
  });

  it("écarte les circulaires à venir ou sans pages quand il y a mieux", () => {
    const all = [flyer("IGA", { status: "preview" }), flyer("Costco", { path: null }), flyer("Super C")];
    assert.equal(pickDefaultLeftFlyer(all, [])?.merchant, "Super C");
  });

  it("supporte une seule circulaire, ou aucune", () => {
    const only = flyer("Maxi");
    assert.equal(pickDefaultRightFlyer([only], only, []), only);
    assert.equal(pickDefaultLeftFlyer([], []), null);
    assert.equal(pickDefaultRightFlyer([], null, []), null);
  });
});

describe("Deux circulaires : noms du choix", () => {
  it("écrit le magasin seul, et ajoute de quoi distinguer ses circulaires", () => {
    const next = { validFrom: "2026-12-31T00:00:00-05:00", validTo: "2027-01-06T23:59:59-05:00" };
    const labels = shortFlyerChoices([flyer("Maxi"), flyer("Metro"), flyer("Metro", next)]).map((c) => c.label);
    assert.deepEqual(labels, ["Maxi", "Metro, du 24 au 30 déc.", "Metro, du 31 déc. au 6 janv."]);
  });

  it("n'écrit jamais deux choix pareils, même avec le même titre et les mêmes dates", () => {
    const labels = shortFlyerChoices([flyer("Metro"), flyer("Metro"), flyer("Metro")]).map((c) => c.label);
    assert.equal(new Set(labels).size, 3);
    for (const l of labels) assert.doesNotMatch(l, /[—·]/);
  });
});
