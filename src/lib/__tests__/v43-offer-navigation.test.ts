import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  compareOfferToReference,
  dedupeOfferPeeks,
  describeFlyerForReturn,
  describeOfferFormat,
  describeTabForReturn,
  explainOfferMatch,
  formatValidityRange,
  isNavigableOffer,
  offerPeekFromComparable,
  offerPeekFromFlyerItem,
  offerPeekFromListItem,
  offerPeekToFlyerItem,
  resolveFlyerPageIndex,
  stepCarouselIndex,
  unitMetricOf,
} from "../offer-navigation";
import { classifyAisle, parseNormalizedUnit } from "../pricing";
import { buildNavUrlSearch, parseNavUrlParams } from "../url-nav";
import type { ComparableOffer, FlyerItem, ShoppingListItem } from "../types";

function makeItem(overrides: Partial<FlyerItem> & { name: string; price: number | null }): FlyerItem {
  const { name, price } = overrides;
  const description = overrides.description ?? null;
  return {
    id: 1001,
    flyerId: 7001,
    merchant: "Maxi",
    merchantLogo: null,
    brand: null,
    description,
    saleStory: null,
    originalPrice: null,
    priceDisplay: price !== null ? `${price.toFixed(2).replace(".", ",")} $` : "Voir en magasin",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: "https://f.wishabi.net/item.jpg",
    validFrom: "2026-12-03T05:00:00Z",
    validTo: "2026-12-10T04:59:59Z",
    left: 100,
    right: 300,
    top: -100,
    bottom: -300,
    pageNumber: 1,
    aisle: classifyAisle(name, null),
    normalizedKey: name.toLowerCase(),
    unitInfo: parseNormalizedUnit(price, name, description, null, null),
    discountPercent: null,
    ...overrides,
  };
}

function makeComparable(overrides: Partial<ComparableOffer> & { name: string; price: number | null }): ComparableOffer {
  const { name, price } = overrides;
  return {
    id: 2002,
    flyerId: 8002,
    merchant: "Super C",
    merchantLogo: null,
    brand: null,
    originalPrice: null,
    priceDisplay: price !== null ? `${price.toFixed(2).replace(".", ",")} $` : "—",
    saleStory: null,
    cutoutImageUrl: null,
    validFrom: "2026-12-03T05:00:00Z",
    validTo: "2026-12-10T04:59:59Z",
    unitInfo: parseNormalizedUnit(price, name, null, null, null),
    savingsVsCurrent: null,
    isCheaper: false,
    ...overrides,
  };
}

describe("V4.3 — OfferPeek : une seule forme d'offre partout", () => {
  it("convertit un FlyerItem en conservant l'article source (coordonnées exactes du circulaire)", () => {
    const item = makeItem({ name: "BEURRE LACTANTIA 454 G", price: 4.97, originalPrice: 6.99 });
    const peek = offerPeekFromFlyerItem(item);
    assert.equal(peek.key, "7001-1001");
    assert.equal(peek.source, item);
    assert.equal(peek.discountPercent, 29);
    assert.equal(isNavigableOffer(peek), true);
    assert.equal(offerPeekToFlyerItem(peek), item, "aller-retour sans perte");
  });

  it("convertit une ComparableOffer (concurrent) et reconstruit un FlyerItem valide pour + Liste", () => {
    const offer = makeComparable({
      name: "BEURRE GAY LEA 454 G",
      price: 4.49,
      brand: "Gay Lea",
      isSameBrand: false,
      formatDiffers: false,
      storeUrl: "https://www.superc.ca/",
    });
    const peek = offerPeekFromComparable(offer);
    assert.equal(peek.key, "8002-2002");
    assert.equal(peek.source, null);
    assert.equal(peek.isSameBrand, false);
    assert.equal(peek.formatDiffers, false);
    assert.equal(peek.storeUrl, "https://www.superc.ca/");
    const asItem = offerPeekToFlyerItem(peek);
    assert.equal(asItem.id, 2002);
    assert.equal(asItem.flyerId, 8002);
    assert.equal(asItem.merchant, "Super C");
    assert.equal(asItem.price, 4.49);
  });

  it("un article de Ma liste sans circulaire n'est pas navigable", () => {
    const base: ShoppingListItem = {
      id: "x",
      name: "Pain",
      merchant: "IGA",
      flyerId: null,
      flyerItemId: null,
      price: 2.99,
      originalPrice: null,
      unitBadge: null,
      quantity: 1,
      aisle: "Boulangerie",
      checked: false,
      isPriceMatch: false,
      priceMatchTargetStore: null,
      cutoutImageUrl: null,
      validFrom: null,
      validTo: null,
      saleStory: null,
      notes: null,
      createdAt: "2026-12-04T00:00:00Z",
    };
    assert.equal(offerPeekFromListItem(base), null);
    const linked = offerPeekFromListItem({ ...base, flyerId: 55, flyerItemId: 66 });
    assert.ok(linked);
    assert.equal(linked.key, "55-66");
    assert.equal(isNavigableOffer(linked), true);
    assert.equal(isNavigableOffer({ id: 0, flyerId: 55 }), false);
  });

  it("dédoublonne les offres du carrousel (même circulaire + même article) en gardant l'ordre", () => {
    const a = offerPeekFromFlyerItem(makeItem({ name: "LAIT 2 L", price: 4.99 }));
    const b = offerPeekFromComparable(makeComparable({ name: "LAIT 2 L", price: 4.49 }));
    const list = dedupeOfferPeeks([a, b, a, b]);
    assert.deepEqual(
      list.map((p) => p.key),
      [a.key, b.key]
    );
  });
});

describe("V4.3 — Quantité & format lisibles", () => {
  it("affiche un multipack comme « 12 × 355 ml »", () => {
    const item = makeItem({
      name: "PEPSI 12 X 355 ML",
      price: 7.99,
      description: "Caisse de 12 canettes de 355 ml",
    });
    const fmt = describeOfferFormat(offerPeekFromFlyerItem(item));
    assert.equal(fmt.isUnknown, false);
    assert.match(fmt.headline, /12\s*×\s*355\s*ml/);
    assert.equal(fmt.packCount, 12);
  });

  it("signale honnêtement un format non précisé", () => {
    const fmt = describeOfferFormat(
      offerPeekFromComparable(makeComparable({ name: "FROMAGES FINS VARIÉS", price: 5.99, unitInfo: null }))
    );
    assert.equal(fmt.isUnknown, true);
    assert.match(fmt.headline, /non précisé/i);
  });

  it("reconnaît un prix au poids (/lb)", () => {
    const item = makeItem({
      name: "POITRINES DE POULET DÉSOSSÉES",
      price: 4.99,
      postPriceText: "/lb",
      unitInfo: parseNormalizedUnit(4.99, "POITRINES DE POULET DÉSOSSÉES", null, "/lb", null),
    });
    const fmt = describeOfferFormat(offerPeekFromFlyerItem(item));
    assert.match(fmt.headline, /poids|\/lb|livre/i);
  });

  it("unitMetricOf convertit les $/lb en $/100 g", () => {
    const m = unitMetricOf({
      quantity: 1,
      rawUnit: "lb",
      per100g: null,
      perLb: 4.5359237,
      per100ml: null,
      perUnit: null,
      displayBadge: null,
      secondaryBadge: null,
    });
    assert.ok(m);
    assert.equal(m.dim, "g");
    assert.ok(Math.abs(m.value - 1) < 0.001);
  });
});

describe("V4.3 — Comparaison honnête avec le produit de départ", () => {
  it("Tropicana 325 ml à 2,00 $ est PLUS cher au 100 ml que 1,36 L à 3,97 $ (piège du petit format)", () => {
    const ref = offerPeekFromFlyerItem(
      makeItem({ name: "JUS TROPICANA 1,36 L", price: 3.97, merchant: "Super C" })
    );
    const small = offerPeekFromComparable(
      makeComparable({ name: "JUS TROPICANA 325 ML", price: 2.0, merchant: "Metro" })
    );
    const cmp = compareOfferToReference(small, ref);
    assert.equal(cmp.basis, "unit");
    assert.equal(cmp.verdict, "pricier");
    assert.match(cmp.label, /plus cher au 100 ml/);
    assert.ok((cmp.deltaPct ?? 0) > 50);
  });

  it("même format : compare au prix total en dollars", () => {
    const ref = offerPeekFromFlyerItem(makeItem({ name: "CÉRÉALES CHEERIOS", price: 5.99, unitInfo: null }));
    const other = offerPeekFromComparable(
      makeComparable({ name: "CÉRÉALES CHEERIOS", price: 4.99, unitInfo: null, formatDiffers: false })
    );
    const cmp = compareOfferToReference(other, ref);
    assert.equal(cmp.basis, "price");
    assert.equal(cmp.verdict, "cheaper");
    assert.equal(cmp.deltaDollars, -1);
    assert.match(cmp.label, /1,00 \$ de moins/);
  });

  it("formats différents sans prix unitaire : aucun faux verdict", () => {
    const ref = offerPeekFromFlyerItem(makeItem({ name: "CÉRÉALES CHEERIOS", price: 5.99, unitInfo: null }));
    const other = offerPeekFromComparable(
      makeComparable({ name: "CÉRÉALES CHEERIOS FORMAT GÉANT", price: 7.99, unitInfo: null, formatDiffers: true })
    );
    const cmp = compareOfferToReference(other, ref);
    assert.equal(cmp.verdict, "unknown");
    assert.match(cmp.label, /Format différent/);
  });

  it("l'offre de départ elle-même n'est pas comparée à elle-même", () => {
    const ref = offerPeekFromFlyerItem(makeItem({ name: "BEURRE LACTANTIA 454 G", price: 4.97 }));
    assert.equal(compareOfferToReference(ref, ref).verdict, "same");
    assert.equal(compareOfferToReference(ref, null).verdict, "unknown");
  });
});

describe("V4.3 — « Pourquoi cette suggestion ? »", () => {
  const lactantia = offerPeekFromFlyerItem(
    makeItem({ name: "BEURRE LACTANTIA 454 G", price: 4.97, brand: "Lactantia" })
  );

  it("même produit, même marque, même format → correspondance exacte", () => {
    const same = offerPeekFromComparable(
      makeComparable({ name: "BEURRE LACTANTIA 454 G", price: 4.79, brand: "Lactantia", isSameBrand: true })
    );
    const ex = explainOfferMatch(lactantia, same);
    assert.ok(ex);
    assert.equal(ex.level, "high");
    assert.ok(ex.reasons.some((r) => r.tone === "good" && /Même marque/.test(r.label)));
    assert.ok(ex.reasons.some((r) => r.tone === "good" && /Même format/.test(r.label)));
  });

  it("autre marque, même format → équivalent à vérifier (jamais « exact »)", () => {
    const gayLea = offerPeekFromComparable(
      makeComparable({ name: "BEURRE GAY LEA 454 G", price: 4.49, brand: "Gay Lea", isSameBrand: false })
    );
    const ex = explainOfferMatch(lactantia, gayLea);
    assert.ok(ex);
    assert.notEqual(ex.level, "high");
    assert.ok(ex.reasons.some((r) => /Autre marque : Gay Lea/.test(r.label)));
  });

  it("margarine proposée pour du beurre → avertissement « Produit apparenté »", () => {
    const margarine = offerPeekFromComparable(
      makeComparable({ name: "MARGARINE BECEL 907 G", price: 5.49, brand: "Becel" })
    );
    const ex = explainOfferMatch(lactantia, margarine);
    assert.ok(ex);
    assert.ok(ex.reasons.some((r) => r.tone === "warn"));
    assert.notEqual(ex.level, "high");
  });

  it("aucune explication sans produit de départ", () => {
    assert.equal(explainOfferMatch(null, lactantia), null);
    assert.equal(explainOfferMatch(lactantia, lactantia), null);
  });
});

describe("V4.3 — Saut précis dans le circulaire & retour", () => {
  const pages = [
    { left: 0, right: 1000 },
    { left: 1000, right: 2000 },
    { left: 2000, right: 3000 },
  ];

  it("trouve la page exacte par la position horizontale de l'article", () => {
    assert.equal(resolveFlyerPageIndex(pages, { left: 2100, right: 2400 }), 2);
    assert.equal(resolveFlyerPageIndex(pages, { left: 900, right: 1200 }), 1);
  });

  it("retombe sur le numéro de page puis borne l'index", () => {
    assert.equal(resolveFlyerPageIndex(pages, { left: 0, right: 0, pageNumber: 2 }), 1);
    assert.equal(resolveFlyerPageIndex(pages, { left: 0, right: 0, pageNumber: 99 }), 2);
    assert.equal(resolveFlyerPageIndex([], { left: 0, right: 0, pageNumber: 3 }), 0);
  });

  it("carrousel : ← → bouclent sans sortir des bornes", () => {
    assert.equal(stepCarouselIndex(0, -1, 5), 4);
    assert.equal(stepCarouselIndex(4, 1, 5), 0);
    assert.equal(stepCarouselIndex(2, 1, 5), 3);
    assert.equal(stepCarouselIndex(0, 1, 0), 0);
  });

  it("libellés de retour clairs et courts", () => {
    assert.equal(describeTabForReturn("favoris", "Beurre"), "Mes Favoris · Beurre");
    assert.equal(describeTabForReturn("comparer"), "Comparer");
    assert.ok(describeTabForReturn("favoris", "x".repeat(80)).length < 50);
    assert.equal(describeFlyerForReturn("Maxi", 2), "Circulaire Maxi · p. 3");
  });

  it("plage de validité lisible", () => {
    const r = formatValidityRange("2026-12-04T12:00:00Z", "2026-12-10T12:00:00Z");
    assert.ok(r && r.includes("→"));
    assert.equal(formatValidityRange(null, null), null);
  });
});

describe("V4.3 — Lien profond ?flyer=…&item=…", () => {
  it("analyse et reconstruit l'article ciblé", () => {
    const nav = parseNavUrlParams("?flyer=7654321&item=998877");
    assert.equal(nav.tab, "circulaires");
    assert.equal(nav.flyerId, 7654321);
    assert.equal(nav.itemId, 998877);
    assert.equal(
      buildNavUrlSearch({ tab: "circulaires", flyerId: 7654321, itemId: 998877 }),
      "?flyer=7654321&item=998877"
    );
  });

  it("ignore item sans circulaire, en mode Split ou non numérique", () => {
    assert.equal(parseNavUrlParams("?item=5").itemId, null);
    assert.equal(parseNavUrlParams("?split=1&flyer=3&item=5").itemId, null);
    assert.equal(parseNavUrlParams("?flyer=3&item=abc").itemId, null);
    assert.equal(buildNavUrlSearch({ tab: "favoris", flyerId: 3, itemId: 5 }), "?tab=favoris");
  });
});

describe("V4.3 — Garde-fous d'intégration", () => {
  const root = path.resolve(__dirname, "../../components");
  const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

  it("l'Aperçu d'offre s'ouvre en portail plein écran au-dessus de la fiche produit", () => {
    const src = read("OfferQuickLook.tsx");
    assert.match(src, /createPortal\(/);
    assert.match(src, /document\.fullscreenElement \?\? document\.body/);
    assert.match(src, /z-\[80\]/);
  });

  it("le lecteur et la fiche cèdent ← → Échap à l'Aperçu d'offre", () => {
    // Le garde-fou du lecteur est dans le code commun aux deux écrans (classique et Vitrine).
    assert.match(read("reader/useFlyerReader.ts"), /isOfferQuickLookOpen\(\)/);
    assert.match(read("FlyerViewer.tsx"), /useFlyerReader\(/);
    assert.match(read("vitrine/VitrineReader.tsx"), /useFlyerReader\(/);
    assert.match(read("ProductModal.tsx"), /isOfferQuickLookOpen\(\)/);
  });

  it("chaque écran expose « Voir dans le circulaire »", () => {
    for (const f of [
      "ProductModal.tsx",
      "FavoritesView.tsx",
      "CompareView.tsx",
      "PromosView.tsx",
      "ShoppingListView.tsx",
    ]) {
      assert.match(read(f), /onOpenInFlyer/, `${f} doit offrir le saut au circulaire`);
    }
    assert.match(read("FlyerInspectorPanel.tsx"), /onPeekOffers/);
  });
});
