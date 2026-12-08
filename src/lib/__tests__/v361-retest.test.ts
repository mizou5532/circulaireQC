import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveOfferVerdict } from "../analytics";
import { clampPanOffset, topAlignedPan } from "../flyer-gestures";
import { parseNormalizedUnit, searchTextMatches, stripRegularPriceMentions } from "../pricing";
import { passesFoodGuard } from "../query-relevance";

const rel = (merchant: string, name: string) => ({
  merchant,
  name,
  description: null,
  price: 5,
  unitInfo: null,
  aisle: "Autres" as const,
});

describe("V3.6.1 — Retest 13 : lecteur, zoom conservé au changement de page", () => {
  it("la nouvelle page est alignée EXACTEMENT en haut (plus de décalage de 42 %)", () => {
    // Hors plein écran, le cadre grandit avec la page : aucun débordement → aucun décalage.
    assert.deepEqual(topAlignedPan(2125, 2125), { x: 0, y: 0 });
    // Plein écran : page de 2125 px dans un cadre de 800 px → haut de page en haut du cadre.
    assert.deepEqual(topAlignedPan(2125, 800), { x: 0, y: 663 });
    // Page plus petite que le cadre : centrée, pas déplacée.
    assert.deepEqual(topAlignedPan(500, 800), { x: 0, y: 0 });
  });

  it("l'ancienne méthode (clampPanOffset avec y énorme) décalait la page hors de vue", () => {
    const old = clampPanOffset({ x: 0, y: Number.MAX_SAFE_INTEGER / 4 }, 1000, 2125, 1000, 2125);
    assert.ok(old.y >= 890, `décalage attendu ≈ 42 % de 2125 px, obtenu ${old.y}`);
  });
});

describe("V3.6.1 — Prix unitaire : le prix régulier au kilo ne fait plus foi", () => {
  it("détail Flipp sans « /lb » : « Rég. 60,99$/kg à 73,49$/kg » n'est plus pris pour l'unité du prix courant", () => {
    const u = parseNormalizedUnit(15.99, "BAVETTE DE BŒUF TOP GOURMET", "Sélection variée Rég. 60,99$/kg à 73,49$/kg", null);
    assert.notEqual(u?.displayBadge, "1,60 $/100g");
  });

  it("hauts de cuisse 3,49 $/lb : 0,77 $/100 g partout (jamais 0,35 $/100 g)", () => {
    const withLb = parseNormalizedUnit(3.49, "HAUTS DE CUISSE DE POULET", "Rég. 9,90$/kg", "/lb 7,69$/kg");
    assert.equal(withLb?.per100g, 0.77);
    const detailOnly = parseNormalizedUnit(3.49, "HAUTS DE CUISSE DE POULET", "Rég. 9,90$/kg", null);
    assert.notEqual(detailOnly?.per100g, 0.35);
  });

  it("le vrai prix au kilo reste reconnu", () => {
    assert.equal(parseNormalizedUnit(8.8, "Poitrines de poulet", "8,80 $/kg")?.per100g, 0.88);
    assert.equal(stripRegularPriceMentions("bavette rég. 32,99 - 72,73/kg sélection"), "bavette   sélection");
  });
});

describe("V3.6.1 — Recherche par mots dans le lecteur", () => {
  it("« mini-concombre » trouve « MINI CONCOMBRES »", () => {
    assert.ok(searchTextMatches("MINI CONCOMBRES 6 un.", "mini-concombre"));
    assert.ok(searchTextMatches("Pommes de terre jaunes", "pomme de terre"));
    assert.ok(!searchTextMatches("Beurre Lactantia", "lait"));
  });
});

describe("V3.6.1 — Retest 14 : garde non alimentaire (désormais aussi côté serveur)", () => {
  const cases: Array<[string, string, string]> = [
    ["Pharmaprix", "REVLON SUPER LUSTROUS Rouge à lèvres, RIMMEL LONDON beurre pour les lèvres", "beurre"],
    ["Long & McQuade Musical Instruments", "Les Paul Custom 70s (table à fini « crème au beurre »)", "beurre"],
    ["Les Fermes Lufa", "Savon au beurre de karité The Soap Works", "beurre"],
    ["Home Hardware", "Plumeur de poulets", "poulet"],
    ["Subway", "Sandwich au poulet teriyaki", "poulet"],
  ];
  for (const [merchant, name, q] of cases) {
    it(`exclut « ${name.slice(0, 32)}… » d'une recherche « ${q} »`, () => {
      assert.equal(passesFoodGuard(rel(merchant, name), q), false);
    });
  }
  it("garde le vrai beurre et permet une recherche non alimentaire", () => {
    assert.equal(passesFoodGuard(rel("Maxi", "BEURRE LACTANTIA, 454 G"), "beurre"), true);
    assert.equal(passesFoodGuard(rel("Les Fermes Lufa", "Savon au beurre de karité"), "savon"), true);
  });
});

// Audit déc. 2026 (§6.1) : la fiche ne baisse plus la note de la grille (9,2 → 7,4). Une seule note,
// la même partout ; l'écart avec Bonichoix est dit dans le résumé (voir DECISIONS.md).
describe("V3.6.1 — Retest 6 : note de la fiche = note de la grille (audit déc. 2026)", () => {
  it("Lactantia 9,2/10 en grille, plus cher au 100 g que Bonichoix (−20 %) → 9,2/10 et l'écart expliqué", () => {
    const r = resolveOfferVerdict({
      score10: 9.2,
      computeScore10: () => 0,
      isRebateOnly: false,
      price: 4.97,
      regularPrice: null,
      percentVsRegular: null,
      statcanLatestPrice: null,
      cheapestComparable: {
        merchant: "Marché Bonichoix",
        price: 7.99,
        priceDisplay: "7,99\u00A0$",
        savingsVsCurrent: null,
        unitInfo: { quantity: 907, rawUnit: "g", per100g: 0.88, perLb: null, per100ml: null, perUnit: null, displayBadge: "0,88\u00A0$/100g", secondaryBadge: null },
      },
      hasAnyFormatDiff: true,
      unitBadge: "1,09\u00A0$/100g",
    });
    assert.equal(r.dealScore10, 9.2);
    assert.match(r.verdictSummary, /Meilleur prix au format ailleurs.*Marché Bonichoix/);
  });
});

describe("V3.6.1 — Service worker : jamais une ancienne version si le réseau répond", () => {
  const sw = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  it("nom de cache versionné (purge des caches « v1 »)", () => {
    assert.match(sw, /CACHE_VERSION = "circulaireqc-v\d+\.\d+\.\d+"/);
    assert.doesNotMatch(sw, /"circulaireqc-v1"/);
  });
  it("plus de stale-while-revalidate sur les pages ; cache d'abord seulement pour /_next/static", () => {
    assert.doesNotMatch(sw, /return cached \|\| networkFetch/);
    assert.match(sw, /\/_next\/static\//);
    assert.match(sw, /networkFirst\(request\)/);
  });
});
