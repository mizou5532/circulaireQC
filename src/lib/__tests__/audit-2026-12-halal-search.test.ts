/**
 * Audit déc. 2026 — §7.1 : « bœuf haché halal » = 0 résultat alors qu'Adonis vend un bœuf haché badgé
 * 🌙 Halal (le mot « halal » n'est pas dans son nom).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { halalAttributeBaseQuery, isStrictlyRelevantToQuery, keepHalalBadged } from "../query-relevance";

describe("Audit déc. 2026 (§7.1) — « halal » tapé = filtre Halal", () => {
  it("« bœuf haché halal » cherche aussi « bœuf haché »", () => {
    assert.equal(halalAttributeBaseQuery("bœuf haché halal"), "bœuf haché");
    assert.equal(halalAttributeBaseQuery("Halal poulet"), "poulet");
    assert.equal(halalAttributeBaseQuery("halal"), null);
    assert.equal(halalAttributeBaseQuery("bœuf haché"), null);
  });

  it("garde seulement les offres badgées Halal, sans doublon", () => {
    const adonis = { id: 1, flyerId: 9, name: "boeuf haché extra-maigre", dietaryTags: ["halal"] };
    const mayrand = { id: 2, flyerId: 8, name: "Bœuf haché mi-maigre", dietaryTags: [] };
    const kept = keepHalalBadged([[], [mayrand, adonis, adonis]]);
    assert.deepEqual(kept.map((i) => i.id), [1]);
  });
});

describe("Audit déc. 2026 (§7.1) — « Précision stricte » et « halal »", () => {
  const base = { price: 12.99, unitInfo: null, aisle: "Viandes & poissons" as const, merchant: "Adonis" };
  it("« agneau halal » garde le gigot d'agneau badgé Halal sans le mot dans son nom", () => {
    assert.equal(isStrictlyRelevantToQuery({ ...base, name: "GIGOT D'AGNEAU", dietaryTags: ["halal"] } as never, "agneau halal"), true);
  });
  it("…mais pas un agneau non badgé, ni un poulet badgé", () => {
    assert.equal(isStrictlyRelevantToQuery({ ...base, name: "GIGOT D'AGNEAU", merchant: "Metro", dietaryTags: [] } as never, "agneau halal"), false);
    assert.equal(isStrictlyRelevantToQuery({ ...base, name: "Pilons de poulet", dietaryTags: ["halal"] } as never, "agneau halal"), false);
  });
});
