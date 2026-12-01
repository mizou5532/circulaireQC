import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { selectAlertMatches } from "../alert-matching";
import {
  computeOneHandedDragZoom,
  computeSmoothWheelZoomFactor,
  detectWheelInputDevice,
  resolveWheelAction,
} from "../flyer-gestures";
import {
  classifyFlyerSchedule,
  matchesOfferTimingFilter,
  resolveOfferTiming,
} from "../offer-timing";
import { parseNormalizedUnit } from "../pricing";
import {
  analyzeProductAnatomy,
  classifyFlyerPageSection,
  cleanProductTitle,
  suggestFavoriteCategory,
} from "../product-anatomy";
import { classifyProductIdentity } from "../product-matcher";
import { isStrictlyRelevantToQuery } from "../query-relevance";
import type { FlyerItem } from "../types";

function makeItem(overrides: Partial<FlyerItem>): FlyerItem {
  return {
    id: 1001,
    flyerId: 500,
    merchant: "Maxi",
    merchantLogo: null,
    name: "Boisson énergisante Red Bull 4 x 250 ml",
    brand: null,
    description: null,
    saleStory: null,
    price: 6.99,
    originalPrice: 9.99,
    priceDisplay: "6,99 $",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: null,
    validFrom: "2026-12-03T05:00:00Z", // Thu Dec 3, 2026 (QC)
    validTo: "2026-12-09T23:59:59Z", // Wed Dec 9, 2026 (QC)
    left: 0,
    right: 100,
    top: 0,
    bottom: 100,
    aisle: "Boissons",
    normalizedKey: "red bull 4x250ml",
    unitInfo: parseNormalizedUnit(6.99, "Boisson énergisante Red Bull 4 x 250 ml"),
    discountPercent: 30,
    ...overrides,
  };
}

describe("V4 — Horloge & offres à jours limités (Pharmaprix, Super C, Avant-première)", () => {
  // Flyer week: Thu Dec 3, 2026 -> Wed Dec 9, 2026 (Sat Dec 5, Sun Dec 6, Mon Dec 7)
  const FLYER_FROM = "2026-12-03T12:00:00Z";
  const FLYER_TO = "2026-12-09T12:00:00Z";

  it("Pharmaprix « Samedi et dimanche seulement » : à venir le jeudi, actif samedi/dimanche, EXPIRÉ le lundi", () => {
    const offer = {
      validFrom: FLYER_FROM,
      validTo: FLYER_TO,
      saleStory: "Samedi et dimanche seulement · 2 jours seulement",
      name: "Red Bull 4 x 250 ml",
    };

    const thu = resolveOfferTiming(offer, "2026-12-03T15:00:00Z");
    assert.equal(thu.status, "upcoming");
    assert.equal(thu.isLimitedDays, true);
    assert.equal(matchesOfferTimingFilter(thu, "active"), false);
    assert.equal(matchesOfferTimingFilter(thu, "upcoming"), true);

    const sat = resolveOfferTiming(offer, "2026-12-05T15:00:00Z");
    assert.equal(sat.isActiveNow, true);
    assert.equal(sat.isExpired, false);
    assert.equal(sat.isLimitedDays, true);
    assert.equal(matchesOfferTimingFilter(sat, "active"), true);

    const sun = resolveOfferTiming(offer, "2026-12-06T15:00:00Z");
    assert.equal(sun.status, "ending_soon");
    assert.equal(sun.isActiveNow, true);
    assert.match(sun.shortBadge, /Aujourd'hui seulement/i);

    const mon = resolveOfferTiming(offer, "2026-12-07T15:00:00Z");
    assert.equal(mon.status, "expired");
    assert.equal(mon.isExpired, true);
    assert.equal(mon.isActiveNow, false);
    // Expirée = masquée partout (active, upcoming ET all) par défaut !
    assert.equal(matchesOfferTimingFilter(mon, "active"), false);
    assert.equal(matchesOfferTimingFilter(mon, "upcoming"), false);
    assert.equal(matchesOfferTimingFilter(mon, "all"), false);
    assert.equal(matchesOfferTimingFilter(mon, "all", true), true);
  });

  it("Super C « Samedi seulement » : à venir le jeudi, aujourd'hui seulement le samedi, EXPIRÉ le dimanche", () => {
    const offer = {
      validFrom: FLYER_FROM,
      validTo: FLYER_TO,
      saleStory: "Spécial samedi seulement !",
      name: "Fraises fraîches 454 g",
    };

    const thu = resolveOfferTiming(offer, "2026-12-03T16:00:00Z");
    assert.equal(thu.isUpcoming, true);
    assert.equal(thu.isLimitedDays, true);

    const sat = resolveOfferTiming(offer, "2026-12-05T16:00:00Z");
    assert.equal(sat.isActiveNow, true);
    assert.equal(sat.daysRemaining, 0);
    assert.match(sat.shortBadge, /Aujourd'hui seulement/i);

    const sun = resolveOfferTiming(offer, "2026-12-06T16:00:00Z");
    assert.equal(sun.isExpired, true);
    assert.equal(matchesOfferTimingFilter(sun, "active"), false);
  });

  it("Dates textuelles explicites « Du 5 au 7 déc. » : actif le 6 déc., expiré le 8 déc.", () => {
    const offer = {
      validFrom: FLYER_FROM,
      validTo: FLYER_TO,
      description: "Offre valide du 5 au 7 déc. seulement",
      name: "Beurre Lactantia 454 g",
    };

    const dec6 = resolveOfferTiming(offer, "2026-12-06T16:00:00Z");
    assert.equal(dec6.isActiveNow, true);
    assert.equal(dec6.isLimitedDays, true);

    const dec8 = resolveOfferTiming(offer, "2026-12-08T16:00:00Z");
    assert.equal(dec8.isExpired, true);
  });

  it("classifyFlyerSchedule distingue clairement Circulaire régulier, Semaine prochaine, Offre éclair et Cahier spécial", () => {
    const now = "2026-12-05T16:00:00Z"; // Sat Dec 5

    const regular = classifyFlyerSchedule(
      {
        name: "Circulaire hebdomadaire",
        validFrom: "2026-12-03T12:00:00Z",
        validTo: "2026-12-09T12:00:00Z",
        status: "active",
      },
      now
    );
    assert.equal(regular.kind, "regular_weekly");
    assert.equal(regular.sortRank, 0);
    assert.equal(regular.isActiveNow, true);

    const nextWeek = classifyFlyerSchedule(
      {
        name: "Circulaire hebdomadaire",
        validFrom: "2026-12-10T12:00:00Z",
        validTo: "2026-12-16T12:00:00Z",
        status: "preview",
      },
      now
    );
    assert.equal(nextWeek.kind, "next_week_weekly");
    assert.equal(nextWeek.isUpcoming, true);

    const flash = classifyFlyerSchedule(
      {
        name: "Spécial fin de semaine 2 jours",
        validFrom: "2026-12-05T12:00:00Z",
        validTo: "2026-12-06T12:00:00Z",
        status: "active",
      },
      now
    );
    assert.equal(flash.kind, "flash_short");

    const catalog = classifyFlyerSchedule(
      {
        name: "Guide des Fêtes & Recevoir",
        validFrom: "2026-11-26T12:00:00Z",
        validTo: "2026-12-24T12:00:00Z",
        status: "active",
      },
      now
    );
    assert.equal(catalog.kind, "seasonal_catalog");
  });

  it("selectAlertMatches masque automatiquement les spéciaux fin de semaine expirés de Mes Favoris", () => {
    const activeMaxi = makeItem({
      id: 1,
      merchant: "Maxi",
      price: 7.49,
      priceDisplay: "7,49 $",
      validFrom: FLYER_FROM,
      validTo: FLYER_TO,
      saleStory: null,
    });
    const expiredPharmaprix = makeItem({
      id: 2,
      merchant: "Pharmaprix",
      price: 5.99,
      priceDisplay: "5,99 $",
      validFrom: FLYER_FROM,
      validTo: FLYER_TO,
      saleStory: "Samedi et dimanche seulement",
    });

    const matchesOnMonday = selectAlertMatches(
      [expiredPharmaprix, activeMaxi],
      "Red Bull",
      5,
      { timingFilter: "active", now: "2026-12-07T16:00:00Z" } // Monday -> weekend special is expired!
    );
    assert.equal(matchesOnMonday.length, 1);
    assert.equal(matchesOnMonday[0].merchant, "Maxi");
  });
});

describe("V4 — Anatomie produit, multi-packs, marques QC & pertinence Red Bull", () => {
  it("Red Bull 4 x 250 ml @ 6,99 $ : extrait marque, famille energy_drink, pack 4, $/can. et $/100ml", () => {
    const item = makeItem({
      name: "Boisson énergisante Red Bull Sans Sucre 4 x 250 ml",
      price: 6.99,
      unitInfo: parseNormalizedUnit(6.99, "Boisson énergisante Red Bull Sans Sucre 4 x 250 ml"),
    });
    const anatomy = analyzeProductAnatomy(item);

    assert.equal(anatomy.brand, "Red Bull");
    assert.equal(anatomy.family, "energy_drink");
    assert.equal(anatomy.favoriteCategory, "Boissons");
    assert.equal(anatomy.packCount, 4);
    assert.equal(anatomy.containerType, "canette");
    assert.equal(anatomy.formatBucket, "pack_small");
    assert.equal(anatomy.perContainerPrice, 1.75);
    assert.equal(anatomy.perContainerBadge, "1,75\u00A0$/can.");
    assert.equal(item.unitInfo?.per100ml, 0.7);
    assert.ok(anatomy.variants.includes("Sans sucre"));
  });

  it("Red Bull caisse 24 canettes de 250 ml @ 43,99 $ (Costco) → pack_bulk + 1,83 $/can.", () => {
    const u = parseNormalizedUnit(43.99, "Red Bull caisse 24 x 250 ml");
    const item = makeItem({
      merchant: "Costco",
      name: "Red Bull caisse 24 x 250 ml",
      price: 43.99,
      unitInfo: u,
    });
    const anatomy = analyzeProductAnatomy(item);

    assert.equal(anatomy.packCount, 24);
    assert.equal(anatomy.formatBucket, "pack_bulk");
    assert.equal(anatomy.perContainerPrice, 1.83);
    assert.equal(anatomy.perContainerBadge, "1,83\u00A0$/can.");
  });

  it("Pertinence stricte : recherche « Red Bull » garde Red Bull et exclut Monster, « boisson energisante » garde les deux", () => {
    const redBull = makeItem({ name: "Red Bull 4 x 250 ml" });
    const monster = makeItem({ name: "Boisson énergisante Monster 473 ml" });

    assert.equal(isStrictlyRelevantToQuery(redBull, "Red Bull"), true);
    assert.equal(isStrictlyRelevantToQuery(monster, "Red Bull"), false);
    assert.equal(isStrictlyRelevantToQuery(redBull, "boisson energisante"), true);
    assert.equal(isStrictlyRelevantToQuery(monster, "boisson energisante"), true);
  });

  it("Marques et familles QC enrichies (Bubly, Lay's, Lactantia)", () => {
    const bubly = classifyProductIdentity({ name: "Eau pétillante Bubly 12 x 355 ml", price: 5.99 });
    assert.equal(bubly.family, "sparkling_water");
    assert.equal(bubly.brand?.key, "bubly");
    assert.equal(
      classifyProductIdentity({ name: "Croustilles Lay's Classique 235 g", price: 3.49 }).family,
      "chips_snacks"
    );
    assert.equal(suggestFavoriteCategory("Red Bull 4x250ml"), "Boissons");
    assert.equal(suggestFavoriteCategory("Poitrine de poulet halal"), "Protéines");
    assert.equal(
      cleanProductTitle("Red Bull 4 x 250 ml variétés sélectionnées voir détails en magasin"),
      "Red Bull 4 x 250 ml"
    );
  });

  it("classifyFlyerPageSection nomme intelligemment les pages d'un circulaire", () => {
    assert.equal(classifyFlyerPageSection(1, []).label, "Vedettes");
    const meatItems = [
      makeItem({ aisle: "Viandes & poissons", name: "Poulet" }),
      makeItem({ aisle: "Viandes & poissons", name: "Bœuf" }),
      makeItem({ aisle: "Boissons", name: "Eau" }),
    ];
    assert.equal(classifyFlyerPageSection(2, meatItems).label, "Viandes");
  });
});

describe("V4 — Navigation & Zoom multi-accessoires (Souris B / Trackpad A / Tactile A)", () => {
  it("Mode Auto : molette souris PC -> ZOOM (Mode B), trackpad MacBook 2 doigts -> PAN (Mode A), pincement -> ZOOM", () => {
    // Classic notched PC mouse wheel tick
    const mouseEvt = { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -100, deltaMode: 0 };
    assert.equal(detectWheelInputDevice(mouseEvt), "mouse_wheel");
    assert.equal(resolveWheelAction(mouseEvt, "auto").action, "zoom");

    // MacBook 2-finger smooth scroll
    const trackpadEvt = { ctrlKey: false, metaKey: false, deltaX: 3, deltaY: 14, deltaMode: 0 };
    assert.equal(detectWheelInputDevice(trackpadEvt), "trackpad_scroll");
    assert.equal(resolveWheelAction(trackpadEvt, "auto").action, "pan");

    // MacBook 2-finger pinch (ctrlKey: true)
    const pinchEvt = { ctrlKey: true, metaKey: false, deltaX: 0, deltaY: -4, deltaMode: 0 };
    assert.equal(detectWheelInputDevice(pinchEvt), "pinch");
    assert.equal(resolveWheelAction(pinchEvt, "auto").action, "zoom");
  });

  it("Mode forcé : Souris (Mode B) zoome toujours, Trackpad (Mode A) glisse sauf pincement", () => {
    const smallScroll = { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -12, deltaMode: 0 };
    assert.equal(resolveWheelAction(smallScroll, "mouse").action, "zoom");

    const bigWheel = { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -120, deltaMode: 0 };
    assert.equal(resolveWheelAction(bigWheel, "trackpad").action, "pan");
    assert.equal(
      resolveWheelAction({ ...bigWheel, ctrlKey: true }, "trackpad").action,
      "zoom"
    );
  });

  it("computeSmoothWheelZoomFactor et computeOneHandedDragZoom restent doux et bornés", () => {
    const zIn = computeSmoothWheelZoomFactor({ deltaY: -100, isPinch: false, sensitivity: "normal" });
    const zOut = computeSmoothWheelZoomFactor({ deltaY: 100, isPinch: false, sensitivity: "normal" });
    assert.ok(zIn > 1.05 && zIn < 1.35, `zoom in attendu doux, obtenu ${zIn}`);
    assert.ok(zOut < 0.95 && zOut > 0.7, `zoom out attendu doux, obtenu ${zOut}`);

    // Mobile 1-handed zoom: drag down zooms in, drag up zooms out, clamped within [minZoom, maxZoom]
    const dragDown = computeOneHandedDragZoom({
      startZoom: 1,
      deltaY: 120,
      minZoom: 1,
      maxZoom: 3.5,
    });
    const dragUp = computeOneHandedDragZoom({
      startZoom: 2,
      deltaY: -200,
      minZoom: 1,
      maxZoom: 3.5,
    });
    assert.ok(dragDown > 1.5 && dragDown <= 3.5);
    assert.ok(dragUp >= 1 && dragUp < 1.5);
  });
});

describe("V4 — Service Worker cache bump", () => {
  it("CACHE_VERSION est bien passé à circulaireqc-v4.0.0", () => {
    const sw = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
    assert.match(sw, /CACHE_VERSION = "circulaireqc-v4\.0\.0"/);
  });
});
