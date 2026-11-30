import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeUnifiedDealScore } from "../deal-score";
import { clampPanOffset, rescalePanToFrame, topAlignedPan } from "../flyer-gestures";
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

describe("V3.6.1 — Retest 6 : note de la fiche reliée à celle de la grille", () => {
  it("Lactantia 9,2/10 en grille, plus cher au 100 g que Bonichoix (−20 %) → 7,4/10 expliqué", () => {
    const u = computeUnifiedDealScore({
      quickScore10: 9.2,
      percentVsRegular: null,
      percentVsMedian: null,
      percentVsStatCan: null,
      overpayPct: 19.8,
      distinctBanners: 8,
    });
    assert.equal(u.dealScore10, 7.4);
  });
});

describe("V3.6.1 — Service worker : jamais une ancienne version si le réseau répond", () => {
  const sw = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  it("nom de cache versionné (purge des caches « v1 »)", () => {
    assert.match(sw, /CACHE_VERSION = "circulaireqc-v3\.6\.1"/);
    assert.doesNotMatch(sw, /"circulaireqc-v1"/);
  });
  it("plus de stale-while-revalidate sur les pages ; cache d'abord seulement pour /_next/static", () => {
    assert.doesNotMatch(sw, /return cached \|\| networkFetch/);
    assert.match(sw, /\/_next\/static\//);
    assert.match(sw, /networkFirst\(request\)/);
  });
});

describe("V3.6.2 — Retest 2 : prix unitaires annoncés par le magasin", () => {
  it("hauts de cuisse Maxi 3,49 $ avec « 769/kg » (virgule manquante) et SANS « /lb » → 0,77 $/100 g", () => {
    const u = parseNormalizedUnit(3.49, "HAUTS DE CUISSE DE POULET FORMAT CLUB, FRAIS", "769/kg", null);
    assert.equal(u?.displayBadge, "3,49\u00A0$/lb");
    assert.equal(u?.per100g, 0.77);
  });

  it("ailes Tigre Géant 5,47 $ ch. « 408-552 g … 0.99-1.34/100 g » → fourchette, jamais 5,47 $/100 g", () => {
    const u = parseNormalizedUnit(5.47, "Ailes de poulet fendues", "408-552 g #603231 0.99-1.34/100 g", "CH.");
    assert.equal(u?.displayBadge, "0,99–1,34\u00A0$/100g");
  });

  it("prix au 100 g annoncé sans format (Lufa) → repris tel quel", () => {
    const u = parseNormalizedUnit(12.5, "Ailes de poulet fendues", null, "2,73 $ / 100 g");
    assert.equal(u?.per100g, 2.73);
  });

  it("un vrai prix au kilo ou au 100 g reste reconnu", () => {
    assert.equal(parseNormalizedUnit(8.8, "Poitrines", null, "/kg")?.per100g, 0.88);
    assert.equal(parseNormalizedUnit(1.99, "Jambon tranché", null, "/100 g")?.per100g, 1.99);
    assert.equal(parseNormalizedUnit(3.62, "Hauts de cuisse Olymel", "N° 50571253. 7,98 $/kg", "lb")?.perLb, 3.62);
  });
});

describe("V3.6.2 — Retest 2 : lecteur, cadre redimensionné", () => {
  it("déplacement remis à l'échelle puis recadré quand le panneau « Mes listes » s'ouvre", () => {
    // cadre 1398 → 1038 px : -600 px × (1038 / 1398) ≈ -445 px, puis recadrage
    const clamp = (p: { x: number; y: number }) => clampPanOffset(p, 1038, 1556, 1038, 1556);
    const next = rescalePanToFrame({ x: -600 * (1038 / 1398), y: -60 * (1038 / 1398) }, clamp);
    assert.ok(Math.abs(next.x) <= Math.round(1038 * 0.42));
    assert.ok(next.x < 0);
  });
});
