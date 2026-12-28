import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildNavUrlSearch, parseNavUrlParams } from "../url-nav";

describe("url-nav.ts — Page & Tab Refresh Persistence", () => {
  it("parses empty query string as non-explicit default circulaires", () => {
    const parsed = parseNavUrlParams("");
    assert.equal(parsed.hasExplicitNav, false);
    assert.equal(parsed.tab, "circulaires");
    assert.equal(parsed.flyerId, null);
    assert.equal(parsed.split, false);
    assert.equal(parsed.query, "");
  });

  it("parses every valid tab parameter accurately", () => {
    for (const tab of ["circulaires", "promos", "comparer", "planificateur", "liste", "favoris", "budget", "recherche"] as const) {
      const parsed = parseNavUrlParams(`?tab=${tab}`);
      assert.equal(parsed.hasExplicitNav, true);
      assert.equal(parsed.tab, tab);
    }
  });

  it("parses open flyer ID, split view, and comparer search query", () => {
    const flyerNav = parseNavUrlParams("?flyer=7654321");
    assert.equal(flyerNav.hasExplicitNav, true);
    assert.equal(flyerNav.tab, "circulaires");
    assert.equal(flyerNav.flyerId, 7654321);
    assert.equal(flyerNav.split, false);

    const splitNav = parseNavUrlParams("?split=1&flyer=12345");
    assert.equal(splitNav.hasExplicitNav, true);
    assert.equal(splitNav.tab, "circulaires");
    assert.equal(splitNav.split, true);
    assert.equal(splitNav.flyerId, 12345);

    const searchNav = parseNavUrlParams("?tab=comparer&q=Poitrine%20de%20poulet");
    assert.equal(searchNav.hasExplicitNav, true);
    assert.equal(searchNav.tab, "comparer");
    assert.equal(searchNav.query, "Poitrine de poulet");
  });

  it("ignores invalid tab or non-numeric flyer IDs gracefully", () => {
    const bad = parseNavUrlParams("?tab=hacked&flyer=abc");
    assert.equal(bad.hasExplicitNav, false);
    assert.equal(bad.tab, "circulaires");
    assert.equal(bad.flyerId, null);
  });

  it("serializes navigation state into clean minimal URL query strings", () => {
    assert.equal(buildNavUrlSearch({ tab: "circulaires" }), "");
    assert.equal(buildNavUrlSearch({ tab: "promos" }), "?tab=promos");
    assert.equal(buildNavUrlSearch({ tab: "circulaires", flyerId: 99123 }), "?flyer=99123");
    assert.equal(buildNavUrlSearch({ tab: "circulaires", split: true, flyerId: 99123 }), "?split=1&flyer=99123");
    assert.equal(buildNavUrlSearch({ tab: "comparer", query: "Beurre" }), "?tab=comparer&q=Beurre");
  });
});
