import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aiConnectGuide, readAiConnection } from "../ai-connect";
import { DEFAULT_APPEARANCE, type UserAppearanceSettings } from "../appearance";
import { CHANGELOG } from "../changelog";
import { formatMoment } from "../vitrine-format";
import { findSettings, resetValues, siteDiagnostic, surfaceForTheme, themeOf } from "../vitrine-settings";

describe("Réglages Vitrine : thème et fond", () => {
  it("range chaque fond dans Clair, Sombre ou Automatique", () => {
    assert.deepEqual(
      (["warm", "mist", "crisp", "sand", "dark", "oled", "auto"] as const).map(themeOf),
      ["light", "light", "light", "light", "dark", "dark", "auto"]
    );
  });

  it("change de thème sans perdre un fond déjà du bon côté", () => {
    assert.equal(surfaceForTheme("light", "sand"), "sand");
    assert.equal(surfaceForTheme("dark", "sand"), "dark");
    assert.equal(surfaceForTheme("dark", "oled"), "oled");
    assert.equal(surfaceForTheme("auto", "oled"), "auto");
    assert.equal(surfaceForTheme("light", "auto"), "warm");
  });
});

describe("Réglages Vitrine : remettre une section au départ", () => {
  it("ne touche qu'aux réglages de la section, et garde de quoi annuler", () => {
    const now: UserAppearanceSettings = { ...DEFAULT_APPEARANCE, accent: "prune", weightUnit: "lb", cornerStyle: "pill" };
    const reset = resetValues(now, DEFAULT_APPEARANCE, ["accent", "cornerStyle", "density"]);
    assert.deepEqual(reset, {
      patch: { accent: "foret", cornerStyle: "rounded" },
      undo: { accent: "prune", cornerStyle: "pill" },
    });
  });

  it("n'offre rien quand la section est déjà au départ", () => {
    assert.equal(resetValues(DEFAULT_APPEARANCE, DEFAULT_APPEARANCE, ["accent", "density"]), null);
    const profile = { loyaltyCards: [] as string[], halalPreference: false };
    assert.equal(resetValues(profile, { loyaltyCards: [], halalPreference: false }, ["loyaltyCards", "halalPreference"]), null);
  });
});

describe("Réglages Vitrine : chercher un réglage", () => {
  const sections = [
    { id: "a", title: "Apparence", rows: [{ title: "Thème", words: "sombre nuit noir" }, { title: "Taille du texte", help: "Partout dans le site" }] },
    { id: "b", title: "Épicerie", rows: [{ title: "Budget par semaine" }] },
  ];

  it("ignore les accents et les majuscules, et cherche aussi dans l'aide et les mots voisins", () => {
    assert.deepEqual(findSettings(sections, "theme").map((s) => s.rows.map((r) => r.title)), [["Thème"]]);
    assert.deepEqual(findSettings(sections, "NUIT").map((s) => s.id), ["a"]);
    assert.deepEqual(findSettings(sections, "texte site").map((s) => s.rows[0].title), ["Taille du texte"]);
  });

  it("montre toute la section quand son nom est cherché, tout quand la case est vide, rien sinon", () => {
    assert.equal(findSettings(sections, "epicerie")[0].rows.length, 1);
    assert.equal(findSettings(sections, "apparence")[0].rows.length, 2);
    assert.equal(findSettings(sections, "  ").length, 2);
    assert.deepEqual(findSettings(sections, "girafe"), []);
  });
});

describe("Réglages Vitrine : diagnostic à copier", () => {
  it("dit l'essentiel sans aucun secret ni donnée personnelle", () => {
    const text = siteDiagnostic({
      build: "2026-12-28T16:30:00.000Z",
      commit: "abc1234",
      browser: "Navigateur d'essai",
      screen: "390 × 844",
      online: true,
      installed: false,
      appearance: DEFAULT_APPEARANCE,
      linked: true,
      lists: 2,
      favorites: 4,
      lastPrice: null,
    });
    assert.match(text, /abc1234/);
    assert.match(text, /390 × 844/);
    assert.match(text, /2 listes/);
    assert.match(text, /Dernier relevé de prix : —/);
    assert.doesNotMatch(text, /QC-|H2X|cqc_|undefined|null/);
  });
});

describe("Date et heure d'un moment", () => {
  it("s'écrit comme au Québec, sur 24 heures", () => {
    assert.equal(formatMoment("2026-12-28T16:30:00.000Z", "America/Toronto").replace(/\u00a0/g, " "), "28 déc. 2026, 11:30");
    assert.equal(formatMoment("2026-11-01T05:05:00.000Z", "America/Toronto").replace(/\u00a0/g, " "), "1er nov. 2026, 01:05");
  });

  it("dit « — » quand il est inconnu", () => {
    for (const missing of [null, undefined, "", "pas une date"]) assert.equal(formatMoment(missing), "—");
  });
});

describe("Quoi de neuf", () => {
  it("va du plus récent au plus ancien, avec une vraie date et au moins un point", () => {
    assert.ok(CHANGELOG.length > 0);
    const dates = CHANGELOG.map((c) => c.date);
    assert.deepEqual(dates, [...dates].sort().reverse());
    for (const c of CHANGELOG) {
      assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(c.points.length > 0, c.date);
    }
  });
});

describe("Brancher un assistant", () => {
  it("met la vraie clé dans les textes à copier, jamais une clé masquée", () => {
    const real = aiConnectGuide("https://exemple.test", "cqc_QCAAAABBBB_0123456789abcdef");
    assert.ok(real.mcpJson.includes("Bearer cqc_QCAAAABBBB_0123456789abcdef"));
    assert.ok(real.claudeCommand.includes("https://exemple.test/api/mcp"));
    const masked = aiConnectGuide("https://exemple.test", "cqc_QCAAAABBBB_••••••••cdef");
    for (const text of [masked.mcpJson, masked.claudeCommand, masked.prompt]) {
      assert.doesNotMatch(text, /•/);
      assert.match(text, /<TA_CLE_API/);
    }
  });

  it("lit la réponse du serveur : réussite, refus expliqué, refus sans détail, erreur", () => {
    assert.deepEqual(
      readAiConnection({ result: { structuredContent: { data: { profile: { syncCode: "QC-1", postalCode: "H2X1Y4", shoppingLists: [1, 2] } } } } }),
      { ok: true, profile: { syncCode: "QC-1", postalCode: "H2X1Y4", lists: 2, stores: 0 } }
    );
    assert.deepEqual(readAiConnection({ result: { isError: true, content: [{ text: '{"error":"Clé révoquée"}' }] } }), { ok: false, message: "Clé révoquée" });
    assert.deepEqual(readAiConnection({ result: { isError: true, content: [{ text: "pas du JSON" }] } }), { ok: false, message: "Accès refusé" });
    assert.deepEqual(readAiConnection({ error: { message: "Trop de demandes" } }), { ok: false, message: "Trop de demandes" });
  });
});
