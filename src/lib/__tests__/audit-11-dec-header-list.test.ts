import { test } from "node:test";
import assert from "node:assert/strict";
import { headerListButtonAction, VALID_NAV_TABS } from "../url-nav";

test("M8 : le bouton Liste a une action sur chaque onglet", () => {
  for (const tab of VALID_NAV_TABS) {
    assert.ok(["toggle-drawer", "go-to-list"].includes(headerListButtonAction(tab)));
  }
});

test("M8 : Favoris, Ma liste et Budget mènent à Ma liste", () => {
  assert.equal(headerListButtonAction("favoris"), "go-to-list");
  assert.equal(headerListButtonAction("liste"), "go-to-list");
  assert.equal(headerListButtonAction("budget"), "go-to-list");
  assert.equal(headerListButtonAction("circulaires"), "toggle-drawer");
});
