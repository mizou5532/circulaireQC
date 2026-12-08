// Audit déc. 2026 — « Précision stricte » : le mot cherché doit commencer un mot du nom.
// Bogue : « eau » ramenait des couteaux, un escabeau, un gâteau et un bateau.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isStrictlyRelevantToQuery } from "../query-relevance";
import { isStrictlyRelevantToQuery as matchesQueryWords } from "../search-taxonomy";

const item = (name: string) =>
  ({ id: 1, flyerId: 1, name, description: "", price: 5, merchant: "Walmart", unitInfo: null, aisle: null }) as never;

test("« eau » ne trouve plus les mots qui cachent « eau » au milieu", () => {
  for (const n of ["Couteaux de cuisine Henckels", "Escabeau 3 marches", "Gâteau au chocolat", "Bateau gonflable"]) {
    assert.equal(isStrictlyRelevantToQuery(item(n), "eau"), false, n);
  }
});

test("« eau » trouve toujours l'eau et les eaux", () => {
  for (const n of ["Eau de source Naya 24 x 500 ml", "Eaux pétillantes Perrier", "Bouteille d'eau Eska"]) {
    assert.equal(isStrictlyRelevantToQuery(item(n), "eau"), true, n);
  }
});

test("pluriels et mots composés restent trouvés", () => {
  assert.equal(isStrictlyRelevantToQuery(item("Tomates italiennes"), "tomate"), true);
  assert.equal(isStrictlyRelevantToQuery(item("Tomate de serre"), "tomates"), true);
  assert.equal(isStrictlyRelevantToQuery(item("Coca-Cola 12 canettes"), "cola"), true);
  assert.equal(isStrictlyRelevantToQuery(item("Bœuf haché mi-maigre"), "boeuf"), true);
  assert.equal(matchesQueryWords(item("McCafé mélange d'automne 80 K-Cups"), "café"), true);
});
