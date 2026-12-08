/**
 * Audit déc. 2026 — §7.4 : pertinence et couverture de la recherche du Comparer.
 * « œufs » : des jouets (œuf mystère Minions par Tubbz, EB Games) ; « lait » : les laits Natrel finement
 * filtré et PurFiltre absents (Flipp ne les renvoie qu'avec « milk ») et le lait Natrel sans lactose
 * « … ou au chocolat » classé « autre ».
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isNonFoodMerchant, isNonFoodProductText } from "../food-guard";
import { classifyProductIdentity } from "../product-matcher";
import { intentExtraSearches, isStrictlyRelevantToQuery } from "../query-relevance";
import { classifyItemAttributes } from "../search-taxonomy";

const base = { price: 5.99, unitInfo: null, aisle: "Produits laitiers & œufs" as const };

describe("Audit déc. 2026 (§7.4) — « œufs » sans jouets", () => {
  it("œuf mystère, œuf surprise, œuf interactif et EB Games = non alimentaire", () => {
    assert.equal(isNonFoodProductText("Minions: œuf mystère par Tubbz"), true);
    assert.equal(isNonFoodProductText("Œuf surprise Gecko"), true);
    assert.equal(isNonFoodProductText("Œuf interactif Yoshi"), true);
    assert.equal(isNonFoodMerchant("EB Games Canada"), true);
  });
  it("la recherche « œufs » écarte le jouet et garde les vrais œufs", () => {
    assert.equal(isStrictlyRelevantToQuery({ ...base, name: "Minions: œuf mystère par Tubbz", merchant: "EB Games Canada" }, "œufs"), false);
    assert.equal(isStrictlyRelevantToQuery({ ...base, name: "ŒUFS BLANCS COMPLIMENTS", merchant: "IGA" }, "œufs"), true);
  });
});

describe("Audit déc. 2026 (§7.4) — « lait » : laits courants présents", () => {
  it("« lait » cherche aussi « milk » et le lait finement filtré", () => {
    assert.ok(intentExtraSearches("lait").includes("milk"));
    assert.ok(intentExtraSearches("Lait").includes("lait finement filtre"));
    assert.deepEqual(intentExtraSearches("beurre"), []);
  });
  it("le lait Natrel sans lactose « … ou au chocolat » est du lait", () => {
    const natrel = { ...base, name: "Lait sans lactose écrémé, 1%, 2%, 3,25% ou au chocolat «Natrel»", description: "2L" };
    assert.equal(classifyProductIdentity(natrel).family, "milk_dairy");
    assert.equal(isStrictlyRelevantToQuery(natrel, "lait"), true);
  });
  it("les laits finement filtrés et PurFiltre sont du lait ; le lait au chocolat seul et le lait de coco non", () => {
    for (const name of ["LAIT FINEMENT FILTRÉ NATREL | NATREL FINE- FILTERED MILK", "Lait PurFiltre Lactantia | Lactantia PurFiltre milk", "LAIT OU LAIT AU CHOCOLAT LACTANTIA ULTRA PUR"]) {
      assert.equal(isStrictlyRelevantToQuery({ ...base, name }, "lait"), true, name);
    }
    for (const name of ["Lait au chocolat «Québon»", "Lait de coco Grace", "LAIT CONDENSÉ EAGLE BRAND"]) {
      assert.equal(isStrictlyRelevantToQuery({ ...base, name }, "lait"), false, name);
    }
  });
});

describe("Audit déc. 2026 (§7.4) — étiquettes de café seulement sur du café", () => {
  const mk = (name: string, aisle = "Produits laitiers & œufs") =>
    ({ id: 1, flyerId: 1, merchant: "Metro", name, description: null, price: 4.99, unitInfo: null, aisle }) as never;
  it("« lait finement filtré » n'est pas du café « Moulu » ; « pain aux grains » pas « En grains »", () => {
    assert.equal(classifyItemAttributes(mk("LAIT FINEMENT FILTRÉ NATREL | NATREL FINE- FILTERED MILK")).coffeeForm, null);
    assert.equal(classifyItemAttributes(mk("Pain aux grains entiers 675 g", "Boulangerie")).coffeeForm, null);
  });
  it("le café garde ses étiquettes", () => {
    assert.equal(classifyItemAttributes(mk("Café moulu Van Houtte 908 g", "Épicerie")).coffeeForm, "ground");
    assert.equal(classifyItemAttributes(mk("Folgers Classic Roast moulu 920 g", "Épicerie")).coffeeForm, "ground");
    assert.equal(classifyItemAttributes(mk("Café en grains Kicking Horse 454 g", "Épicerie")).coffeeForm, "beans");
  });
});
