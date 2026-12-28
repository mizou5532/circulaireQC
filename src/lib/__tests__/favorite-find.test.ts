import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findFavoriteProduct } from "../item-actions";

const FAVS = [
  { id: "a", label: "Beurre salé", query: "beurre" },
  { id: "b", label: "Mûres, 170 g", query: "mures" },
];

test("le favori se retrouve par son nom, par sa recherche ou par le nom nettoyé", () => {
  assert.equal(findFavoriteProduct(FAVS, "BEURRE SALÉ")?.id, "a");
  assert.equal(findFavoriteProduct(FAVS, " Beurre ")?.id, "a");
  assert.equal(findFavoriteProduct(FAVS, "MÛRES, 170 G")?.id, "b");
  assert.equal(findFavoriteProduct(FAVS, "Margarine"), undefined);
  assert.equal(findFavoriteProduct(FAVS, "   "), undefined);
});

test("enregistrer une alerte sur un produit déjà suivi change la cible, ça ne le retire plus", () => {
  const read = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
  assert.match(read("AppShell.tsx"), /existing && options\?\.keep/);
  for (const file of ["ProductModal.tsx", "vitrine/VitrineProduct.tsx"]) {
    assert.match(read(file), /onToggleWatch\([^;]*\{ keep: true \}\)/, file);
  }
});
