/**
 * Audit déc. 2026 — §6.3 : badges, « Bas », médiane et « moins cher chez » viennent de la liste affichée.
 *
 * Avant : le « Bas » et la médiane de l'inspecteur mêlaient l'historique et Statistique Canada aux
 * offres de la semaine (céleri MarchesTAU : Bas 1,93 $ avec 0 offre listée ; pain Provigo : médiane
 * 3,97 $ avec 0 offre ailleurs) ; « meilleur prix observé » s'affichait alors qu'Adonis était listé
 * moins cher (Cheez Whiz) ; « moins cher chez Marché Ami 2,29 $ » citait une offre absente de la liste.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isNonFoodProductText } from "../food-guard";
import { evaluateProductMatch } from "../product-matcher";
import { passesFoodGuard } from "../query-relevance";
import {
  cheaperElsewhereSentence,
  cheaperListedOffer,
  isCheapestAmongListed,
  listedOfferStats,
  summaryForShownOffers,
  summaryMatchesListedOffers,
} from "../listed-offers";
import type { ComparableOffer, NormalizedUnitInfo } from "../types";

function unit(extra: Partial<NormalizedUnitInfo>): NormalizedUnitInfo {
  return {
    quantity: 1,
    rawUnit: "g",
    per100g: null,
    perLb: null,
    per100ml: null,
    perUnit: null,
    displayBadge: null,
    secondaryBadge: null,
    ...extra,
  };
}

let nextId = 100;
function listed(merchant: string, price: number, extra: Partial<ComparableOffer> = {}): ComparableOffer {
  const id = nextId++;
  return {
    id,
    flyerId: id,
    merchant,
    merchantLogo: null,
    name: "produit",
    price,
    originalPrice: null,
    priceDisplay: `${price.toFixed(2).replace(".", ",")} $`,
    saleStory: null,
    cutoutImageUrl: null,
    validFrom: null,
    validTo: null,
    unitInfo: null,
    savingsVsCurrent: null,
    isCheaper: false,
    ...extra,
  };
}

describe("Audit §6.3 — « Bas », médiane et « Haut » de la liste affichée", () => {
  it("céleri MarchesTAU sans autre offre listée : Bas = son propre prix, aucune médiane", () => {
    const s = listedOfferStats({ merchant: "MarchesTAU", price: 1.99, unitInfo: null }, []);
    assert.equal(s.otherCount, 0);
    assert.equal(s.minPrice, 1.99);
    assert.equal(s.maxPrice, 1.99);
    assert.equal(s.medianPrice, null);
  });

  it("Bas = le plus bas des offres listées (et de l'offre regardée) ; médiane seulement avec des offres", () => {
    const s = listedOfferStats({ merchant: "Pasquier", price: 4.49, unitInfo: null }, [
      listed("Adonis", 2.75),
      listed("Metro", 5.29),
    ]);
    assert.equal(s.otherCount, 2);
    assert.equal(s.minPrice, 2.75);
    assert.equal(s.maxPrice, 5.29);
    assert.equal(s.medianPrice, 4.49);
  });

  it("un autre format n'entre pas dans Bas / Haut (on ne compare pas 4 L et 1 L au prix total)", () => {
    const s = listedOfferStats({ merchant: "IGA", price: 3.49, unitInfo: null }, [
      listed("Maxi", 6.99, { formatDiffers: true }),
    ]);
    assert.equal(s.otherCount, 0);
    assert.equal(s.maxPrice, 3.49);
    assert.equal(s.medianPrice, null);
  });
});

describe("Audit §6.3 — « moins cher chez » et « meilleur prix » d'après la liste affichée", () => {
  it("Cheez Whiz : Adonis listé à 2,75 $ → pas « meilleur prix » pour Pasquier à 4,49 $, et Adonis est cité", () => {
    const ref = { merchant: "Pasquier", price: 4.49, unitInfo: null };
    const offers = [listed("Adonis", 2.75), listed("Metro", 5.29)];
    assert.equal(isCheapestAmongListed(ref, offers), false);
    const cheaper = cheaperListedOffer(ref, offers);
    assert.equal(cheaper?.offer.merchant, "Adonis");
    assert.match(cheaperElsewhereSentence(ref, cheaper!), /1,74.*moins cher chez Adonis \(2,75/);
  });

  it("aucune autre offre listée → jamais « meilleur prix » (rien à quoi se comparer)", () => {
    assert.equal(isCheapestAmongListed({ merchant: "MarchesTAU", price: 1.99, unitInfo: null }, []), false);
  });

  it("vraiment le plus bas de la liste → « meilleur prix » permis", () => {
    const ref = { merchant: "Maxi", price: 3.49, unitInfo: null };
    assert.equal(isCheapestAmongListed(ref, [listed("IGA", 3.99), listed("Metro", 4.49)]), true);
    assert.equal(cheaperListedOffer(ref, [listed("IGA", 3.99)]), null);
  });

  it("formats différents : on compare au 100 g, et le prix unitaire tranche", () => {
    const ref = { merchant: "Metro", price: 3.49, unitInfo: unit({ per100g: 1.4, displayBadge: "1,40 $/100g" }) };
    const gros = listed("Walmart", 4.97, { formatDiffers: true, unitInfo: unit({ per100g: 1.09, displayBadge: "1,09 $/100g" }) });
    assert.equal(isCheapestAmongListed(ref, [gros]), false);
    const cheaper = cheaperListedOffer(ref, [gros]);
    assert.equal(cheaper?.basis, "unit");
    assert.match(cheaperElsewhereSentence(ref, cheaper!), /Walmart/);
  });

  it("la même bannière ne compte pas comme « ailleurs »", () => {
    const ref = { merchant: "Super C", price: 2.99, unitInfo: null };
    assert.equal(cheaperListedOffer(ref, [listed("Super C", 1.99)]), null);
  });

  it("une mention qui cite une offre absente de la liste est repérée (Provigo → « Marché Ami 2,29 $ »)", () => {
    const shown = [listed("IGA", 2.49)];
    assert.equal(summaryMatchesListedOffers({ id: 999, flyerId: 999 }, shown), false);
    assert.equal(summaryMatchesListedOffers({ id: shown[0].id, flyerId: shown[0].flyerId }, shown), true);
    assert.equal(summaryMatchesListedOffers(null, shown), true);
  });

  it("résumé qui cite une offre cachée : refait d'après la liste affichée", () => {
    const ref = { merchant: "Provigo", price: 3.49, unitInfo: null };
    const shown = [listed("IGA", 2.99), listed("Metro", 3.99)];
    const fromServer = "1,20 $ moins cher chez Marché Ami (2,29 $) — idéal pour un Imbattable !";
    const fixed = summaryForShownOffers(fromServer, { id: 999, flyerId: 999 }, ref, shown);
    assert.doesNotMatch(fixed, /Marché Ami/);
    assert.match(fixed, /moins cher chez IGA \(2,99/);
    // Rien de moins cher dans la liste : phrase neutre, aucune offre citée
    assert.equal(
      summaryForShownOffers(fromServer, { id: 999, flyerId: 999 }, ref, [listed("Metro", 3.99)]),
      "Offre dans la norme des circulaires actuels au Québec."
    );
    // Offre citée bien affichée : le résumé du serveur reste
    assert.equal(summaryForShownOffers(fromServer, { id: shown[0].id, flyerId: shown[0].flyerId }, ref, shown), fromServer);
  });
});

describe("Audit déc. 2026 (§6.3) — vaisselle à vin jamais comparée au vin", () => {
  it("« Verres à vin rouge ou blanc » (Stokes) est non alimentaire", () => {
    assert.equal(isNonFoodProductText("LUSTER Verres à vin rouge ou blanc"), true);
    assert.equal(isNonFoodProductText("Flûtes à champagne, ens. de 4"), true);
    assert.equal(isNonFoodProductText("Tire-bouchon à levier"), true);
    assert.equal(isNonFoodProductText("Carafe à décanter 1 L"), true);
  });
  it("le vin, la bière et le verre de yogourt restent de l'alimentation", () => {
    assert.equal(isNonFoodProductText("VINS ROUGES OU BLANCS DE 750 ML"), false);
    assert.equal(isNonFoodProductText("Vin blanc Revolution 1 L"), false);
    assert.equal(isNonFoodProductText("Yogourt en pot de verre 500 g"), false);
    assert.equal(isNonFoodProductText("Vinaigre de vin rouge"), false);
  });
  it("la fiche ne compare pas le vin à des verres à vin", () => {
    const wine = { name: "VINS ROUGES OU BLANCS DE 750 ML", merchant: "Maxi", price: 9.59 };
    const glasses = { name: "LUSTER Verres à vin rouge ou blanc", merchant: "Stokes", price: 4.98 };
    const m = evaluateProductMatch(wine, glasses);
    assert.equal(m.compatible, false);
  });
});

describe("Audit déc. 2026 (§6.3) — chercher des verres à vin les trouve encore", () => {
  it("la requête « verres à vin » garde les verres ; « vin » les écarte", () => {
    const glasses = { name: "LUSTER Verres à vin rouge ou blanc", merchant: "Stokes", price: 4.98, unitInfo: null, aisle: "Fruits & légumes" as const };
    assert.equal(passesFoodGuard(glasses, "verres à vin"), true);
    assert.equal(passesFoodGuard(glasses, "tire-bouchon"), true);
    assert.equal(passesFoodGuard(glasses, "vin"), false);
  });
});
