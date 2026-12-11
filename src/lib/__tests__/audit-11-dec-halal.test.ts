import { test } from "node:test";
import assert from "node:assert/strict";
import { detectDietaryTags } from "../pricing";

test("M5 : la marque « Zabiha Halal » donne le badge Halal", () => {
  const tags = detectDietaryTags("FUMÉES AU POULET, 12 UN.", "Club Entrepôt", null, "économisez 3,98$ à l'achat de 2", "Zabiha Halal");
  assert.ok(tags.includes("halal"));
});

test("M5 : sans marque ni mot halal, pas de badge (on ne devine pas)", () => {
  const tags = detectDietaryTags("PILONS DE POULET", "Maxi", "Format club, frais 3.58/kg", null, null);
  assert.ok(!tags.includes("halal"));
});

test("M5 : une marque halal n'annule pas l'exclusion porc", () => {
  const tags = detectDietaryTags("Bacon de porc", "Maxi", null, null, "Zabiha Halal");
  assert.ok(!tags.includes("halal"));
});
