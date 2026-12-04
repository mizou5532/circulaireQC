import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isSafePublicHttpsImageUrl } from "../../app/api/image-proxy/route";
import { buildCleanProductPhotoQueries } from "../../app/api/product-image/route";
import robots from "../../app/robots";
import { resolveFavoriteComparisonPlan } from "../favorite-filters";
import { estimateQuickDealScore10 } from "../pricing";
import { classifyProductIdentity } from "../product-matcher";
import {
  mergeFavoriteProductPreservingPhoto,
  mergeHydratedProfiles,
  reconcileProfileWrite,
} from "../profile-sync";
import { buildWeeklyPromosReport } from "../promos-engine";
import { isStrictlyRelevantToQuery } from "../query-relevance";
import { BUILTIN_STAPLE_PHOTOS, findBuiltInStaplePhoto } from "../staple-images";
import type { SnapshotDealRow } from "../db";
import type { FavoriteProduct, FlyerItem, UserProfileState } from "../types";

function makeProfile(overrides: Partial<UserProfileState> = {}): UserProfileState {
  return {
    syncCode: "QC-TEST-1234",
    postalCode: "H1G2T4",
    priceMatchStore: "Maxi",
    loyaltyCards: [],
    halalPreference: false,
    weeklyBudgetTarget: 150,
    familySyncEnabled: true,
    favoriteMerchants: [],
    favoriteProducts: [],
    shoppingList: [],
    shoppingLists: [],
    staples: [],
    budgetHistory: [],
    updatedAt: "2026-12-02T12:00:00.000Z",
    ...overrides,
  };
}

function makeItem(overrides: Partial<FlyerItem>): FlyerItem {
  const id = overrides.id ?? Math.floor(Math.random() * 1_000_000);
  return {
    id,
    flyerId: 8249653,
    merchant: "Super C",
    name: "Beurre Lactantia 454 g",
    brand: "Lactantia",
    description: null,
    saleStory: null,
    price: 4.88,
    originalPrice: null,
    priceDisplay: "4,88\u00A0$",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: "https://f.wishabi.net/page_items/sample.jpg",
    validFrom: "2026-12-03T00:00:00Z",
    validTo: "2026-12-09T23:59:59Z",
    left: 0,
    right: 100,
    top: 100,
    bottom: 0,
    aisle: "Produits laitiers & œufs",
    normalizedKey: `item_${id}`,
    unitInfo: null,
    discountPercent: null,
    ...overrides,
  };
}

describe("V4.2 Overhaul — Safe Browsing, Photos verrouillées, Comparaison large & Refonte Aubaines", () => {
  describe("1. Durcissement Safe Browsing & Transparence", () => {
    it("expose robots.ts autorisant / et bloquant /api/, ainsi que security.txt et SW ≥ v4.2", () => {
      const cfg = robots();
      assert.ok(cfg.rules);
      const rule = Array.isArray(cfg.rules) ? cfg.rules[0] : cfg.rules;
      assert.equal(rule.userAgent, "*");
      assert.equal(rule.allow, "/");
      assert.ok(
        Array.isArray(rule.disallow)
          ? rule.disallow.includes("/api/")
          : rule.disallow === "/api/"
      );

      const secTxtPath = path.join(process.cwd(), "public", ".well-known", "security.txt");
      assert.ok(fs.existsSync(secTxtPath), "public/.well-known/security.txt doit exister");
      const secTxt = fs.readFileSync(secTxtPath, "utf8");
      assert.match(secTxt, /Contact:/i);

      const swPath = path.join(process.cwd(), "public", "sw.js");
      const swContent = fs.readFileSync(swPath, "utf8");
      assert.match(swContent, /CACHE_VERSION\s*=\s*"circulaireqc-v4\.([2-9]|\d{2,})\.\d+"/);
    });

    it("LoyaltyWalletModal ne contient plus de faux numéro de carte 16 chiffres et bloque l'autocomplete", () => {
      const modalPath = path.join(
        process.cwd(),
        "src",
        "components",
        "LoyaltyWalletModal.tsx"
      );
      const content = fs.readFileSync(modalPath, "utf8");
      assert.equal(content.includes("6032 2000 1234 5678"), false);
      assert.match(content, /autoComplete="off"/);
      assert.match(content, /data-lpignore="true"/);
    });
  });

  describe("2. Photos verrouillées & réconciliation anti-écrasement multi-appareils", () => {
    it("empêche un ordinateur B (localStorage obsolète) d'écraser une photo verrouillée sur l'ordinateur A", () => {
      const favOnA: FavoriteProduct = {
        id: "fav-beurre",
        query: "beurre",
        label: "Beurre Lactantia 454 g",
        targetPrice: 4.99,
        preferredUnit: "item",
        referenceImageUrl: "data:image/webp;base64,CUSTOM_PHOTO_A",
        referenceImageLocked: true,
        photoUpdatedAt: "2026-12-02T18:00:00.000Z",
        createdAt: "2026-12-01T10:00:00.000Z",
      };

      const cloudProfile = makeProfile({
        updatedAt: "2026-12-02T18:00:05.000Z",
        favoriteProducts: [favOnA],
      });

      const staleComputerB = makeProfile({
        updatedAt: "2026-12-01T15:00:00.000Z",
        favoriteProducts: [
          {
            ...favOnA,
            referenceImageUrl: null,
            referenceImageLocked: false,
            photoUpdatedAt: null,
          },
        ],
      });

      const reconciled = reconcileProfileWrite(cloudProfile, staleComputerB, {
        clientUpdatedAt: "2026-12-01T15:00:00.000Z",
      });

      assert.equal(
        reconciled.favoriteProducts[0].referenceImageUrl,
        "data:image/webp;base64,CUSTOM_PHOTO_A"
      );
      assert.equal(reconciled.favoriteProducts[0].referenceImageLocked, true);
    });

    it("préserve la photo verrouillée de l'ordinateur A même si l'ordinateur B modifie sa liste d'achats", () => {
      const favA: FavoriteProduct = {
        id: "fav-lait",
        query: "lait",
        label: "Lait 2 %",
        targetPrice: 4.49,
        preferredUnit: "item",
        referenceImageUrl: "data:image/webp;base64,MILK_PHOTO_A",
        referenceImageLocked: true,
        photoUpdatedAt: "2026-12-02T19:00:00.000Z",
        createdAt: "2026-12-01T10:00:00.000Z",
      };

      const existing = makeProfile({
        updatedAt: "2026-12-02T19:00:00.000Z",
        favoriteProducts: [favA],
      });

      const incomingFromB = makeProfile({
        updatedAt: "2026-12-02T19:05:00.000Z",
        weeklyBudgetTarget: 175,
        favoriteProducts: [
          {
            ...favA,
            referenceImageUrl: "https://old-expired-url.example/milk.jpg",
            referenceImageLocked: true,
            photoUpdatedAt: "2026-12-01T12:00:00.000Z", // plus ancien que A
          },
        ],
      });

      const reconciled = reconcileProfileWrite(existing, incomingFromB, {
        clientUpdatedAt: "2026-12-02T19:00:00.000Z",
      });

      assert.equal(reconciled.weeklyBudgetTarget, 175);
      assert.equal(
        reconciled.favoriteProducts[0].referenceImageUrl,
        "data:image/webp;base64,MILK_PHOTO_A"
      );
    });

    it("autorise la réinitialisation explicite vers Auto quand photoUpdatedAt est plus récent", () => {
      const existing: FavoriteProduct = {
        id: "fav-rb",
        query: "Red Bull",
        label: "Red Bull",
        targetPrice: 7.49,
        preferredUnit: "item",
        referenceImageUrl: "data:image/webp;base64,OLD_PHOTO",
        referenceImageLocked: true,
        photoUpdatedAt: "2026-12-02T18:00:00.000Z",
        createdAt: "2026-12-01T10:00:00.000Z",
      };

      const explicitReset: FavoriteProduct = {
        ...existing,
        referenceImageUrl: null,
        referenceImageLocked: false,
        autoImageUrl: null,
        photoUpdatedAt: "2026-12-02T19:30:00.000Z",
      };

      const merged = mergeFavoriteProductPreservingPhoto(existing, explicitReset);
      assert.equal(merged.referenceImageUrl, null);
      assert.equal(merged.referenceImageLocked, false);
    });

    it("mergeHydratedProfiles combine le profil le plus récent et les photos verrouillées plus récentes", () => {
      const local = makeProfile({
        updatedAt: "2026-12-02T17:00:00.000Z",
        favoriteProducts: [
          {
            id: "fav-1",
            query: "beurre",
            label: "Beurre",
            targetPrice: 4.99,
            preferredUnit: "item",
            referenceImageUrl: "data:image/webp;base64,LOCAL_NEWER_PHOTO",
            referenceImageLocked: true,
            photoUpdatedAt: "2026-12-02T20:00:00.000Z",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      });
      const remote = makeProfile({
        updatedAt: "2026-12-02T19:00:00.000Z",
        postalCode: "G1R4P5",
        favoriteProducts: [
          {
            id: "fav-1",
            query: "beurre",
            label: "Beurre",
            targetPrice: 4.79,
            preferredUnit: "item",
            referenceImageUrl: "data:image/webp;base64,REMOTE_OLDER_PHOTO",
            referenceImageLocked: true,
            photoUpdatedAt: "2026-12-02T18:00:00.000Z",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      });

      const merged = mergeHydratedProfiles(local, remote);
      assert.equal(merged.postalCode, "G1R4P5");
      assert.equal(merged.favoriteProducts[0].targetPrice, 4.79);
      assert.equal(
        merged.favoriteProducts[0].referenceImageUrl,
        "data:image/webp;base64,LOCAL_NEWER_PHOTO"
      );
    });

    it("isSafePublicHttpsImageUrl bloque les hôtes privés/SSRF et accepte HTTPS public", () => {
      assert.equal(isSafePublicHttpsImageUrl("http://example.com/a.jpg"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://localhost/a.png"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://127.0.0.1/a.png"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://169.254.169.254/latest"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://192.168.1.50/img.jpg"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://10.0.0.1/img.jpg"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://172.16.0.1/img.jpg"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://[::1]/img.jpg"), null);
      assert.equal(isSafePublicHttpsImageUrl("https://printer.local/img.jpg"), null);

      const ok = isSafePublicHttpsImageUrl("https://images.openfoodfacts.org/images/products/123.jpg");
      assert.ok(ok !== null);
      assert.equal(ok?.hostname, "images.openfoodfacts.org");
    });

    it("nettoie les titres bruyants de circulaires pour Open Food Facts et couvre les 24 essentiels locaux SVG", () => {
      const milkQ = buildCleanProductPhotoQueries(
        "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L"
      );
      assert.ok(milkQ.length >= 1);
      assert.equal(milkQ[0].includes("1,52"), false);

      assert.equal(BUILTIN_STAPLE_PHOTOS.length, 24);
      for (const entry of BUILTIN_STAPLE_PHOTOS) {
        assert.ok(entry.dataUrl.startsWith("data:image/svg+xml"), `SVG valide attendu pour ${entry.id}`);
      }

      assert.equal(findBuiltInStaplePhoto("Beurre Lactantia 454 g")?.id, "beurre_454g");
      assert.equal(findBuiltInStaplePhoto("LAIT PURFILTRE OU SANS LACTOSE LACTANTIA")?.id, "lait_sans_lactose");
      assert.equal(findBuiltInStaplePhoto("Lait 2 % Natrel")?.id, "lait_2");
      assert.equal(findBuiltInStaplePhoto("LANGUETTES, PÉPITES OU CROQUETTES DE POULET FLAMINGO")?.id, "poulet_pane");
      assert.equal(findBuiltInStaplePhoto("Lave-glace -40°C 3,78 L")?.id, "lave_glace_auto");
    });
  });

  describe("3. Comparaison multi-magasins élargie & précision du matcher (Beurre, Lait, Poulet, Monster)", () => {
    it("élargit intelligemment Beurre Lactantia, Lait PurFiltre et Poulet Flamingo tout en gardant Red Bull et Monster purs", () => {
      const butterPlan = resolveFavoriteComparisonPlan({
        query: "BEURRE LACTANTIA, 454 G",
        label: "BEURRE LACTANTIA, 454 G",
      });
      assert.equal(butterPlan.intentQuery, "beurre");
      assert.equal(butterPlan.isPureBrandOnly, false);
      assert.equal(butterPlan.broadFamilyQuery, "beurre");
      assert.ok(butterPlan.searchQueries.includes("beurre"));

      const milkPlan = resolveFavoriteComparisonPlan({
        query: "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L",
        label: "LAIT PURFILTRE OU SANS LACTOSE LACTANTIA, 1,52/2 L",
      });
      assert.equal(milkPlan.intentQuery, "lait");
      assert.equal(milkPlan.isPureBrandOnly, false);
      assert.equal(milkPlan.broadFamilyQuery, "lait");
      assert.ok(milkPlan.searchQueries.includes("lait"));

      const chickenPlan = resolveFavoriteComparisonPlan({
        query: "LANGUETTES, PÉPITES OU CROQUETTES DE POULET FLAMINGO",
        label: "LANGUETTES, PÉPITES OU CROQUETTES DE POULET FLAMINGO",
      });
      assert.equal(chickenPlan.isPureBrandOnly, false);
      assert.equal(chickenPlan.intentQuery, "pepites poulet");
      assert.ok(
        chickenPlan.searchQueries.some((q) => q.includes("pepites") || q.includes("poulet"))
      );

      const rbPlan = resolveFavoriteComparisonPlan({ query: "Red Bull", label: "Red Bull" });
      assert.equal(rbPlan.isPureBrandOnly, true);
      assert.equal(rbPlan.intentQuery, "Red Bull");

      const monsterPlan = resolveFavoriteComparisonPlan({ query: "Monster", label: "Monster" });
      assert.equal(monsterPlan.isPureBrandOnly, true);
      assert.equal(monsterPlan.intentQuery, "Monster");
    });

    it("bloque biscuits/bûches pour Beurre, Nutella/lait de poule/Parmigiano pour Lait, et jouets Monster Jam pour Monster", () => {
      // Beurre
      const butterItems = [
        makeItem({ id: 10, name: "Beurre salé Sélection 454 g" }),
        makeItem({ id: 11, name: "Biscuits au beurre Walker's 300 g", aisle: "Garde-manger" }),
        makeItem({ id: 12, name: "Bûche crème au beurre Première Moisson", aisle: "Boulangerie" }),
      ];
      assert.deepEqual(
        butterItems.filter((i) => isStrictlyRelevantToQuery(i, "beurre")).map((i) => i.id),
        [10]
      );
      assert.equal(
        classifyProductIdentity({ name: "Biscuits au beurre Walker's 300 g", price: 5.99 }).family !== "dairy_butter",
        true
      );

      // Lait (y compris combo LAIT OU LAIT AU CHOCOLAT mais excluant Nutella/Parmigiano/lait de poule)
      const milkItems = [
        makeItem({ id: 20, name: "Lait Natrel 2 % 2 L" }),
        makeItem({ id: 21, name: "LAIT OU LAIT AU CHOCOLAT QUÉBON 2 L" }),
        makeItem({ id: 22, name: "Tartinade Nutella aux noisettes", aisle: "Garde-manger" }),
        makeItem({ id: 23, name: "Lait de poule Natrel 1 L" }),
        makeItem({ id: 24, name: "Fromage Parmigiano Reggiano au lait de vache" }),
      ];
      assert.deepEqual(
        milkItems.filter((i) => isStrictlyRelevantToQuery(i, "lait")).map((i) => i.id),
        [20, 21]
      );

      // Poulet pané (croquettes/pépites combinées avec ailes acceptées, ailes seules refusées)
      const chickenItems = [
        makeItem({
          id: 30,
          name: "Croquettes, filets ou ailes de poulet St-Hubert 550 g",
          aisle: "Surgelés",
        }),
        makeItem({
          id: 31,
          name: "Ailes de poulet BBQ Flamingo 600 g",
          aisle: "Surgelés",
        }),
      ];
      assert.deepEqual(
        chickenItems.filter((i) => isStrictlyRelevantToQuery(i, "pepites poulet")).map((i) => i.id),
        [30]
      );

      // Monster Energy vs Monster Jam jouet
      const monsterItems = [
        makeItem({ id: 1, merchant: "Super C", name: "Boisson énergisante Monster Energy 473 ml", aisle: "Boissons", price: 2.49 }),
        makeItem({ id: 2, merchant: "Maxi", name: "Monster Energy Ultra 4 x 473 ml", aisle: "Boissons", price: 8.99 }),
        makeItem({ id: 3, merchant: "Walmart", name: "Camion jouet Monster Jam 1:64", aisle: "Autres", price: 5.97 }),
      ];
      const filteredMonster = monsterItems.filter((i) => isStrictlyRelevantToQuery(i, "monster"));
      assert.deepEqual(
        filteredMonster.map((i) => i.id),
        [1, 2]
      );
    });
  });

  describe("4. Refonte Aubaines V4.2 (Vedettes Page 1, scoring Super C sans prix barré & rejet marchand fantôme)", () => {
    it("note justement les viandes/fruits Super C sans prix barré ni /lb explicite dans le titre", () => {
      const superCChicken = makeItem({
        merchant: "Super C",
        name: "Poitrines de poulet désossées",
        aisle: "Viandes & poissons",
        price: 4.44,
        originalPrice: null,
        unitInfo: null,
      });
      const superCBeef = makeItem({
        merchant: "Super C",
        name: "Bœuf haché maigre format familial",
        aisle: "Viandes & poissons",
        price: 4.88,
        originalPrice: null,
        unitInfo: null,
      });
      const superCStrawberries = makeItem({
        merchant: "Super C",
        name: "Fraises fraîches 454 g",
        aisle: "Fruits & légumes",
        price: 1.99,
        originalPrice: null,
        unitInfo: null,
      });

      assert.ok(estimateQuickDealScore10(superCChicken) >= 8.2);
      assert.ok(estimateQuickDealScore10(superCBeef) >= 8.0);
      assert.ok(estimateQuickDealScore10(superCStrawberries) >= 8.5);
    });

    it("construit frontPageSpotlights depuis pageNumber === 1 et filtre le marchand fantôme 'Circulaire'", () => {
      const phantomRow: SnapshotDealRow = {
        flyer_id: 1,
        flyer_item_id: 9999,
        merchant_id: null,
        merchant_name: "Circulaire",
        product_name: "Poulet entier 1,99 $/lb",
        normalized_key: "poulet_fantome",
        brand: null,
        aisle: "Viandes & poissons",
        price: 1.99,
        original_price: 4.99,
        per_100g: 0.44,
        per_lb: 1.99,
        per_100ml: null,
        unit_badge: "1,99\u00A0$/lb",
        sale_story: "Prix choc",
        cutout_image_url: null,
        valid_from: "2026-12-03T00:00:00Z",
        valid_to: "2026-12-09T23:59:59Z",
      };

      const liveItems: FlyerItem[] = [
        makeItem({
          id: 1001,
          flyerId: 8249653,
          merchant: "Super C",
          name: "Poitrines de poulet désossées",
          aisle: "Viandes & poissons",
          price: 4.44,
          pageNumber: 1,
        }),
        makeItem({
          id: 1002,
          flyerId: 8249653,
          merchant: "Super C",
          name: "Fraises fraîches 454 g",
          aisle: "Fruits & légumes",
          price: 1.99,
          pageNumber: 1,
        }),
        makeItem({
          id: 1003,
          flyerId: 8249653,
          merchant: "Super C",
          name: "Beurre Lactantia 454 g",
          aisle: "Produits laitiers & œufs",
          price: 4.88,
          pageNumber: 3,
        }),
        makeItem({
          id: 2001,
          flyerId: 8249700,
          merchant: "Maxi",
          name: "Côtelettes de porc fraîches",
          aisle: "Viandes & poissons",
          price: 2.44,
          pageNumber: 1,
        }),
        makeItem({
          id: 2002,
          flyerId: 8249700,
          merchant: "Maxi",
          name: "Lait Natrel 2 % 2 L",
          aisle: "Produits laitiers & œufs",
          price: 4.29,
          pageNumber: 2,
        }),
        makeItem({
          id: 2003,
          flyerId: 8249700,
          merchant: "Maxi",
          name: "Bacon fumé 375 g",
          aisle: "Viandes & poissons",
          price: 3.99,
          pageNumber: 1,
        }),
      ];

      const report = buildWeeklyPromosReport({
        postalCode: "H1G2T4",
        halalOnly: false,
        backend: "supabase",
        activeRows: [phantomRow],
        liveItems,
        historyByKey: new Map(),
        nowDate: new Date("2026-12-04T15:00:00Z"),
      });

      const catalog = report.allGreatDeals ?? [];
      assert.equal(
        catalog.some((d) => d.merchant.toLowerCase() === "circulaire"),
        false,
        "Le marchand fantôme 'Circulaire' ne doit jamais apparaître"
      );
      assert.equal(
        report.bannerLeaderboard.some((b) => b.merchant.toLowerCase() === "circulaire"),
        false
      );

      assert.ok(report.frontPageSpotlights && report.frontPageSpotlights.length >= 2);
      const superCSpot = report.frontPageSpotlights?.find((s) => s.merchant === "Super C");
      assert.ok(superCSpot, "Super C doit avoir une vitrine Vedettes Page 1");
      assert.equal(superCSpot?.flyerId, 8249653);
      assert.equal(superCSpot?.frontPageCount, 2);
      assert.ok(superCSpot!.items.slice(0, 2).every((d) => d.isFrontPage));
      assert.ok(
        catalog.filter((d) => d.merchant === "Super C").length >= 3,
        "Toutes les aubaines Super C (Page 1 + pages intérieures) doivent être dans allGreatDeals"
      );
    });
  });
});
