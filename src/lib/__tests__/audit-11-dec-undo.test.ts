import { test } from "node:test";
import assert from "node:assert/strict";
import { removeWithUndo, restoreRemoved } from "../undo-remove";

const same = (a: { id: string }, b: { id: string }) => a.id === b.id;

test("M7 : supprimer puis Annuler remet le favori à sa place", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const { next, removed } = removeWithUndo(list, (x) => x.id === "b");
  assert.deepEqual(next.map((x) => x.id), ["a", "c"]);
  assert.ok(removed);
  assert.deepEqual(restoreRemoved(next, removed!, same).map((x) => x.id), ["a", "b", "c"]);
});

test("M7 : Annuler deux fois ne crée pas de doublon", () => {
  const list = [{ id: "a" }, { id: "b" }];
  const { next, removed } = removeWithUndo(list, (x) => x.id === "a");
  const once = restoreRemoved(next, removed!, same);
  assert.deepEqual(restoreRemoved(once, removed!, same).map((x) => x.id), ["a", "b"]);
});

test("M7 : la liste a raccourci entre-temps : le favori revient à la fin", () => {
  const removed = { item: { id: "z" }, index: 9 };
  assert.deepEqual(restoreRemoved([{ id: "a" }], removed, same).map((x) => x.id), ["a", "z"]);
});
