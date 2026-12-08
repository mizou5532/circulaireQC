// Hors rapport (relevé pendant l'audit) : familles de comparaison trop larges.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyProductIdentity } from "../product-matcher";

const fam = (name: string, description = "") =>
  classifyProductIdentity({ name, description } as Parameters<typeof classifyProductIdentity>[0]).family;

test("« purée … au bon goût de beurre » n'est pas du beurre", () => {
  assert.notEqual(fam("PURÉE DE POMMES DE TERRE, 8 À 10 PORTIONS", "Purée de pommes de terre lisse au bon goût de beurre."), "dairy_butter");
  assert.equal(fam("Beurre Lactantia 454 g"), "dairy_butter");
});

test("Miracle Whip se compare aux condiments (mayonnaise), pas aux confitures", () => {
  assert.equal(fam("tartinade Miracle Whip Kraft"), "condiments_sauces");
  assert.equal(fam("Tartinade Nutella 725 g"), "jam_spreads");
});
