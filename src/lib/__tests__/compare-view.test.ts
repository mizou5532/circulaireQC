import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterCompareItems, type CompareFilterOptions } from "../compare-view";
import type { FlyerItem } from "../types";

/** Mercredi 9 déc. 2026, 12 h (Montréal) : les circulaires de jeudi sont déjà publiés. */
const NOW = new Date("2026-12-09T17:00:00Z");
const ACTIVE = { validFrom: "2026-12-03T00:00:00-05:00", validTo: "2026-12-09T23:59:59-05:00" };
const UPCOMING = { validFrom: "2026-12-10T00:00:00-05:00", validTo: "2026-12-16T23:59:59-05:00" };
const EXPIRED = { validFrom: "2026-11-26T00:00:00-05:00", validTo: "2026-12-02T23:59:59-05:00" };

let nextId = 1;
function offer(partial: Partial<FlyerItem> & Pick<FlyerItem, "name" | "merchant">): FlyerItem {
  const id = nextId++;
  return {
    id,
    flyerId: 1,
    brand: null,
    description: null,
    saleStory: null,
    price: 4.99,
    originalPrice: null,
    priceDisplay: "4,99 $",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: "Viandes & poissons",
    normalizedKey: partial.name.toLowerCase(),
    unitInfo: null,
    discountPercent: null,
    ...ACTIVE,
    ...partial,
  };
}

const LOT: FlyerItem[] = [
  offer({ merchant: "Maxi", name: "Poitrines de poulet désossées" }),
  offer({ merchant: "Maxi", name: "Cuisses de poulet avec os" }),
  offer({ merchant: "Adonis", name: "Pilons de poulet Halal", dietaryTags: ["halal"] }),
  offer({ merchant: "Adonis", name: "Poitrines de poulet désossées Halal", dietaryTags: ["halal"], ...UPCOMING }),
  offer({ merchant: "Metro", name: "Poulet entier frais", ...UPCOMING }),
  offer({ merchant: "IGA", name: "Ailes de poulet", ...EXPIRED }),
  offer({ merchant: "Metro", name: "Nourriture pour chats saveur poulet" }),
];

function opts(overrides: Partial<CompareFilterOptions> = {}): CompareFilterOptions {
  return {
    query: "poulet",
    strictRelevance: true,
    storeMatches: () => true,
    dietary: "all",
    refinements: {},
    timingFilter: "active",
    showExpired: false,
    now: NOW,
    ...overrides,
  };
}

describe("Audit §3.2 — Comparer : chaque compteur = les cartes qu'il annonce", () => {
  it("En cours + Semaine prochaine = Tous ; les expirées ont leur compteur à part", () => {
    for (const timingFilter of ["active", "upcoming", "all"] as const) {
      const r = filterCompareItems(LOT, opts({ timingFilter }));
      assert.equal(r.timingCounts.active + r.timingCounts.upcoming, r.timingCounts.all);
      const shown = timingFilter === "active" ? r.timingCounts.active : timingFilter === "upcoming" ? r.timingCounts.upcoming : r.timingCounts.all;
      assert.equal(r.visible.length, shown, `pastille ${timingFilter}`);
    }
    const withExpired = filterCompareItems(LOT, opts({ timingFilter: "all", showExpired: true }));
    assert.equal(withExpired.visible.length, withExpired.timingCounts.all + withExpired.timingCounts.expired);
  });

  it("les pastilles de validité suivent les facettes (régime, magasin, affinage)", () => {
    const halal = filterCompareItems(LOT, opts({ dietary: "halal", timingFilter: "all" }));
    assert.deepEqual(halal.timingCounts, { active: 1, upcoming: 1, expired: 0, all: 2 });
    assert.equal(halal.visible.length, 2);

    const maxi = filterCompareItems(LOT, opts({ storeMatches: (m) => m === "Maxi" }));
    assert.equal(maxi.timingCounts.active, 2);
    assert.equal(maxi.timingCounts.upcoming, 0);
  });

  it("le bandeau du régime compte les cartes affichées, avec tous les autres filtres", () => {
    // 🌙 Halal + bannière Adonis + En cours : 1 carte (et non « 2 sur 7 »).
    const r = filterCompareItems(LOT, opts({ dietary: "halal", storeMatches: (m) => m === "Adonis" }));
    assert.equal(r.visible.length, 1);
    // Sans le filtre Halal (mêmes autres filtres) : 1 carte aussi chez Adonis en cours.
    assert.equal(r.visibleWithoutDietary, 1);
    assert.equal(filterCompareItems(LOT, opts()).visibleWithoutDietary, null);
  });

  it("le menu des bannières ne liste que les bannières qui ont des cartes", () => {
    const r = filterCompareItems(LOT, opts({ timingFilter: "active" }));
    // IGA (seulement expirée) et la nourriture pour chats de Metro ne comptent pas.
    assert.deepEqual(r.stores, ["Adonis", "Maxi"]);
    const tous = filterCompareItems(LOT, opts({ timingFilter: "all" }));
    assert.deepEqual(tous.stores, ["Adonis", "Maxi", "Metro"]);
    // Le menu ignore le filtre de magasin lui-même (on peut toujours changer de bannière).
    const maxiSeul = filterCompareItems(LOT, opts({ timingFilter: "all", storeMatches: (m) => m === "Maxi" }));
    assert.deepEqual(maxiSeul.stores, ["Adonis", "Maxi", "Metro"]);
  });

  it("la précision stricte retire le hors-sujet et le compte", () => {
    const strict = filterCompareItems(LOT, opts({ timingFilter: "all" }));
    assert.ok(!strict.visible.some((i) => /chats/i.test(i.name)));
    const loose = filterCompareItems(LOT, opts({ timingFilter: "all", strictRelevance: false }));
    assert.equal(loose.visible.length - strict.visible.length, strict.excludedByRelevance);
  });
});
