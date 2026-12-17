import { test } from "node:test";
import assert from "node:assert/strict";
import { applyListReset, countAffected, resetToastMessage, restoreListItems } from "../list-reset";

const items = [
  { id: "a", checked: true, name: "Lait" },
  { id: "b", checked: false, name: "Pain" },
  { id: "c", checked: true, name: "Œufs" },
];

test("tout décocher garde les articles et enlève les crochets", () => {
  const out = applyListReset(items, "uncheck");
  assert.equal(out.length, 3);
  assert.ok(out.every((i) => !i.checked));
  assert.deepEqual(out.map((i) => i.name), ["Lait", "Pain", "Œufs"]);
  // l'original n'est pas modifié (pour pouvoir annuler)
  assert.equal(items[0].checked, true);
});

test("retirer les cochés ne garde que le reste", () => {
  assert.deepEqual(applyListReset(items, "checked").map((i) => i.id), ["b"]);
});

test("vider la liste retire tout", () => {
  assert.deepEqual(applyListReset(items, "all"), []);
});

test("compte des articles touchés", () => {
  assert.equal(countAffected(items, "all"), 3);
  assert.equal(countAffected(items, "checked"), 2);
  assert.equal(countAffected(items, "uncheck"), 2);
  assert.equal(countAffected([], "all"), 0);
});

test("messages courts au singulier et au pluriel", () => {
  assert.equal(resetToastMessage("all", 1), "Liste vidée (1 article)");
  assert.equal(resetToastMessage("all", 4), "Liste vidée (4 articles)");
  assert.equal(resetToastMessage("uncheck", 2), "2 articles décochés");
  assert.equal(resetToastMessage("checked", 1), "1 article coché retiré");
});

test("annuler remet les articles dans la bonne liste, même si une autre est active", () => {
  const lists = [
    { id: "L1", items: [] as typeof items },
    { id: "L2", items: [items[1]] },
  ];
  const restored = restoreListItems(lists, "L1", items);
  assert.equal(restored[0].items.length, 3);
  assert.equal(restored[1].items.length, 1);
});

test("annuler sur une liste supprimée ne casse rien", () => {
  const lists = [{ id: "L2", items: [] as typeof items }];
  assert.deepEqual(restoreListItems(lists, "L1", items), lists);
});
