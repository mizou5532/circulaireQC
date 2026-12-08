// Audit déc. 2026 (§9.5) — Le texte de l'optimiseur suit l'onglet « Imbattables (N) ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { tripOptimizerProofText } from "../shopping-helpers";

test("0 article Imbattable (le seul vient d'être retiré) : plus de « 1 preuve Imbattable »", () => {
  const t = tripOptimizerProofText(0, "Maxi");
  assert.doesNotMatch(t, /\d+ preuves? Imbattable/);
  assert.match(t, /Aucun article n'est encore marqué « Imbattable »/);
});

test("1 et 2 preuves : singulier et pluriel", () => {
  assert.match(tripOptimizerProofText(1, "Maxi"), /1 preuve Imbattable .*chez Maxi/);
  assert.match(tripOptimizerProofText(2, "Walmart"), /2 preuves Imbattable/);
});
