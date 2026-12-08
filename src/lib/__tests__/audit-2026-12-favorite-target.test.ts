// Audit déc. 2026 (§9.2) — une seule règle pour la cible d'un nouveau favori.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultFavoriteTarget } from "../item-actions";

test("cible = prix de l'offre ; pas de cible sans prix", () => {
  assert.equal(defaultFavoriteTarget({ price: 1.98 }), 1.98); // framboises (avant : 1,88 $ depuis la grille)
  assert.equal(defaultFavoriteTarget({ price: 159.99 }), 159.99); // Ninja Costco (avant : 151,99 $)
  assert.equal(defaultFavoriteTarget({ price: null }), null);
  assert.equal(defaultFavoriteTarget({ price: 4, isRebateOnly: true }), null);
});

test("aucun écran ne calcule plus sa propre cible (× 0,95 ou prix brut)", () => {
  const dir = join(process.cwd(), "src", "components");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    const src = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(src, /\*\s*0\.95/, f);
    assert.doesNotMatch(src, /onToggleWatch\(\s*\w+\s*,\s*\w+\.price\s*\)/, f);
  }
});
