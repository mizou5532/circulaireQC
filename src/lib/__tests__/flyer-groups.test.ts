import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { FlyerSummary } from "../types";
import {
  buildBannerProfiles,
  groupByBanner,
  isBannerInView,
  mainWeekRange,
  scheduleFlyers,
  sortBannerGroups,
  splitGroupForPicker,
} from "../flyer-groups";
import { merchantCanonicalKey } from "../product-matcher";

const NOW = new Date("2026-12-28T10:00:00-05:00");
let nextId = 1;
function flyer(merchant: string, from: string, to: string, extra: Partial<FlyerSummary> = {}): FlyerSummary {
  const id = nextId++;
  return {
    id,
    merchant,
    merchantId: id,
    merchantLogo: null,
    name: "Circulaire",
    validFrom: `${from}T00:00:00-05:00`,
    validTo: `${to}T23:59:59-05:00`,
    availableFrom: `${from}T00:00:00-05:00`,
    categories: ["Groceries"],
    thumbnailUrl: null,
    path: null,
    width: 1,
    height: 1,
    resolutions: [],
    postalCode: "H2X1Y4",
    status: "active",
    isMajorQuebecGrocery: true,
    ...extra,
  };
}

const FLYERS = [
  flyer("Provigo", "2026-12-26", "2026-12-29"),
  flyer("Maxi", "2026-12-24", "2026-12-30"),
  flyer("Maxi", "2026-12-31", "2027-01-06"),
  flyer("IGA", "2026-12-24", "2026-12-30"),
  flyer("IGA", "2026-11-26", "2026-12-30", { name: "Place aux desserts" }),
  flyer("Adonis", "2026-12-24", "2026-12-30"),
  flyer("Jean Coutu", "2026-12-26", "2026-12-31"),
  flyer("Metro", "2026-12-17", "2026-12-23"),
  flyer("RONA", "2026-12-17", "2026-12-30", { isMajorQuebecGrocery: false, categories: ["Home"] }),
];
const scheduled = scheduleFlyers(FLYERS, NOW);
const names = (l: Array<{ merchant: string }>) => l.map((g) => g.merchant);

describe("Regroupement des circulaires par bannière", () => {
  it("ne garde jamais un circulaire expiré", () => {
    assert.ok(!names(groupByBanner(scheduled, "all")).includes("Metro"));
    assert.equal(buildBannerProfiles(scheduled).has(merchantCanonicalKey("Metro")), false);
  });

  it("respecte la période choisie, et « tous » = cette semaine + à venir", () => {
    const count = (t: "active" | "upcoming" | "all") =>
      groupByBanner(scheduled, t).reduce((n, g) => n + g.scheduledFlyers.length, 0);
    assert.equal(count("upcoming"), 1);
    assert.equal(count("active") + count("upcoming"), count("all"));
    assert.deepEqual(names(groupByBanner(scheduled, "upcoming")), ["Maxi"]);
  });

  it("met le circulaire de la semaine avant les cahiers spéciaux", () => {
    const iga = groupByBanner(scheduled, "active").find((g) => g.merchant === "IGA")!;
    assert.equal(iga.primary.flyer.name, "Circulaire");
    const parts = splitGroupForPicker(iga);
    assert.equal(parts.activeMain.length, 1);
    assert.equal(parts.specials.length, 1);
    assert.equal(parts.upcoming.length, 0);
  });

  it("classe chaque bannière dans la bonne catégorie", () => {
    const profiles = buildBannerProfiles(scheduled);
    const seen = (m: string, category: "epicerie" | "halal_special" | "favoris" | "pharmacie" | "tous", text = "") =>
      isBannerInView(profiles.get(merchantCanonicalKey(m)), { category, isFavorite: m === "IGA", text });
    assert.equal(seen("Maxi", "epicerie"), true);
    assert.equal(seen("Jean Coutu", "epicerie"), false);
    assert.equal(seen("Jean Coutu", "pharmacie"), true);
    assert.equal(seen("RONA", "epicerie"), false);
    assert.equal(seen("RONA", "tous"), true);
    assert.equal(seen("Adonis", "halal_special"), true);
    assert.equal(seen("IGA", "favoris"), true);
    assert.equal(seen("Maxi", "favoris"), false);
    assert.equal(seen("IGA", "tous", "dessert"), true);
    assert.equal(seen("Maxi", "tous", "dessert"), false);
    assert.equal(seen("Metro", "tous"), false);
  });

  it("met les magasins favoris en premier, sans changer la liste reçue", () => {
    const groups = groupByBanner(scheduled, "active");
    const before = names(groups);
    const sorted = sortBannerGroups(groups, "pertinence", new Set([merchantCanonicalKey("Adonis")]));
    assert.equal(sorted[0].merchant, "Adonis");
    assert.equal(names(sorted).indexOf("Jean Coutu") > names(sorted).indexOf("IGA"), true);
    assert.deepEqual(names(groups), before);
    assert.deepEqual(names(sortBannerGroups(groups, "az", new Set())), [...before].sort((a, b) => a.localeCompare(b, "fr-CA")));
    assert.equal(names(sortBannerGroups(groupByBanner(scheduled, "all"), "nouveaux", new Set()))[0], "Maxi");
  });

  it("trouve la période principale de la semaine", () => {
    assert.equal(mainWeekRange(scheduled, "active")?.from.slice(0, 10), "2026-12-24");
    assert.equal(mainWeekRange(scheduled, "active")?.to.slice(0, 10), "2026-12-30");
    assert.equal(mainWeekRange(scheduled, "upcoming")?.from.slice(0, 10), "2026-12-31");
    assert.equal(mainWeekRange([], "active"), null);
  });
});
