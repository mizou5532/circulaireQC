import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { formatQuebecFlyerTitle } from "../flyer-title";
import { formatCAD, formatPriceDisplay, formatSavings } from "../pricing";

const COMPONENTS_DIR = path.join(process.cwd(), "src", "components");
const componentSources = readdirSync(COMPONENTS_DIR)
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => ({ f, src: readFileSync(path.join(COMPONENTS_DIR, f), "utf8") }));

describe("V3.5 Lot 6 — [P1-14] Typographie québécoise", () => {
  it("formatCAD utilise une espace insécable avant $", () => {
    assert.equal(formatCAD(4.77), "4,77 $");
    assert.ok(!formatCAD(4.77).includes(" "));
    assert.equal(formatPriceDisplay(2.85, null, "LB"), "2,85 $/lb");
    assert.equal(formatSavings(4.02), "+4,02 $");
  });

  it("aucun montant « x,xx $ » construit à la main avec une espace ordinaire dans les composants", () => {
    for (const { f, src } of componentSources) {
      assert.doesNotMatch(src, /toFixed\(2\)\.replace\("\.", ","\)\} \$/, f);
    }
  });

  it("titres Flipp traduits (variantes)", () => {
    assert.equal(formatQuebecFlyerTitle("Weekly Flyer"), "Circulaire de la semaine");
    assert.equal(formatQuebecFlyerTitle("Flyer - Valid until December 3"), "Circulaire");
    assert.equal(formatQuebecFlyerTitle("Black Friday"), "Vendredi fou");
    assert.equal(formatQuebecFlyerTitle("Circulaire Noël"), "Circulaire Noël");
  });
});

describe("V3.5 Lot 6 — [P1-18] Libellés grand public & accessibilité", () => {
  it("plus aucun « Expert Keepa » visible", () => {
    for (const { f, src } of componentSources) {
      assert.doesNotMatch(src, /"Expert Keepa"/, f);
    }
  });

  it("les boutons de fermeture « X » ont un aria-label", () => {
    for (const { f, src } of componentSources) {
      const re = /<button\b([\s\S]*?)>\s*<X className="[^"]*"\s*\/>\s*<\/button>/g;
      for (const m of src.matchAll(re)) {
        assert.match(m[1], /aria-label=/, `${f} : bouton X sans aria-label`);
      }
    }
  });
});

describe("V3.5 Lot 6 — [P1-16] / [P1-17] Confirmations & synchro honnête", () => {
  it("suppression de liste et d'historique Budget passent par une confirmation", () => {
    const list = componentSources.find((c) => c.f === "ShoppingListView.tsx")!.src;
    assert.match(list, /askDeleteList\(/);
    assert.doesNotMatch(list, /onClick=\{\(\) => onDeleteList\(/);
    const budget = componentSources.find((c) => c.f === "BudgetView.tsx")!.src;
    assert.match(budget, /setConfirmDeleteId\(entry\.id\)/);
  });

  it("plus de « Synchro active » ni « Synchronisé sur tous tes appareils » inconditionnels", () => {
    const settings = componentSources.find((c) => c.f === "SettingsModal.tsx")!.src;
    assert.doesNotMatch(settings, /<span>Synchro active<\/span>/);
    assert.match(settings, /syncLinkedAt/);
    const wallet = componentSources.find((c) => c.f === "LoyaltyWalletModal.tsx")!.src;
    assert.doesNotMatch(wallet, /· Synchronisé sur tous tes appareils/);
  });
});
